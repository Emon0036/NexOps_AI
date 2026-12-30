/**
 * Run before sending new work to the live site: npm run deploy:check
 * Looks for secrets in the files Git would send, runs the checks and tests, builds the site and,
 * when backend/.env.cloud exists, saves a backup of the cloud database. It publishes nothing.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const root = fileURLToPath(new URL('..', import.meta.url));
const at = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));

function stop(message) {
  console.error(`\ndeploy:check: STOP. ${message}`);
  process.exit(1);
}

// A pasted Neon connection string carries its password inside a URL, so *_URL settings
// count as secrets too, and the password component is scanned for on its own.
function secretValues(name, value) {
  const values = [[name, value]];
  try {
    const password = decodeURIComponent(new URL(value).password);
    if (password.length >= 8) values.push([`${name} password`, password]);
  } catch {
    // Not a URL: the whole value above is what gets scanned for.
  }
  return values;
}

// Connection strings that are safe to have in the repo: local development, CI throwaways
// and documentation placeholders. Anything else with a password in it stops the check.
const SAFE_URL_PASSWORDS = new Set([
  'nexops',
  'nexops_test',
  'ci-test-only',
  'pw',
  'password',
  'secret',
  'test',
]);
function isSafeDatabaseUrl(raw) {
  try {
    const url = new URL(raw);
    return (
      ['127.0.0.1', 'localhost', '::1'].includes(url.hostname) ||
      url.hostname.includes('example') ||
      SAFE_URL_PASSWORDS.has(decodeURIComponent(url.password))
    );
  } catch {
    return false;
  }
}

function checkSecrets() {
  const secrets = ['backend/.env', 'backend/.env.cloud']
    .filter((file) => existsSync(at(file)))
    .flatMap((file) => Object.entries(parseEnv(readFileSync(at(file), 'utf8'))))
    .filter(([name, value]) => /SECRET|PASSWORD|KEY|TOKEN|URL/.test(name) && value.length >= 8)
    .flatMap(([name, value]) => secretValues(name, value));
  const git = spawnSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 1e8,
  });
  if (git.status !== 0) stop('Git could not list the project files.');
  const found = [];
  for (const file of git.stdout.split('\0').filter((name) => name && existsSync(at(name)))) {
    const text = readFileSync(at(file), 'latin1');
    for (const [name, value] of secrets) if (text.includes(value)) found.push(`${name} in ${file}`);
    // Catch a database URL pasted from anywhere, not only from the settings files.
    for (const [raw] of text.matchAll(/postgres(?:ql)?:\/\/[^\s"'<>]+/g)) {
      let hasPassword;
      try {
        hasPassword = new URL(raw).password.length > 0;
      } catch {
        hasPassword = false;
      }
      if (hasPassword && !isSafeDatabaseUrl(raw)) {
        found.push(`a Postgres connection string with a password in ${file}`);
      }
    }
  }
  if (found.length)
    stop(`Secret values are in files Git would send:\n  - ${[...new Set(found)].join('\n  - ')}`);
  console.log('deploy:check: no secret from your settings is in the project files');
}

checkSecrets();
const steps = [
  ['code check', 'lint'],
  ['tests', 'test'],
  ['database tests', 'test:db'],
  ['website build', 'build'],
  ...(existsSync(at('backend/.env.cloud')) ? [['cloud backup', 'cloud:backup']] : []),
];
for (const [label, script] of steps) {
  console.log(`\ndeploy:check: ${label}`);
  // One fixed command string: npm is a .cmd file on Windows and needs the shell.
  const { status } = spawnSync(`npm run ${script}`, { cwd: root, stdio: 'inherit', shell: true });
  if (status !== 0) {
    const hint =
      script === 'cloud:backup'
        ? ' The backup needs the PostgreSQL 17 client tools (pg_dump/pg_restore) installed.'
        : '';
    stop(`The ${label} step failed.${hint} Nothing was published.`);
  }
}
console.log('\ndeploy:check: everything passed. The work is ready to go to GitHub.');
