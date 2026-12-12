import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config/env.js';
import { createDatabasePool } from '../src/db/pool.js';
import { withTransaction } from '../src/db/pool.js';
import { insertAuditLog } from '../src/modules/audit/audit.repository.js';
import { encryptPageToken } from '../src/modules/messenger/messenger.crypto.js';
import { createMetaClient } from '../src/modules/messenger/meta.client.js';
import { upsertVerifiedPage } from '../src/modules/messenger/messenger.repository.js';

const envFile = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

function argumentsFrom(argv) {
  const parsed = {};
  for (let index = 0; index < argv.length; index += 1) {
    const option = argv[index];
    if (!['--business-id', '--owner-email'].includes(option) || parsed[option]) {
      throw new Error('Use --business-id <id> and --owner-email <account email>.');
    }
    parsed[option] = argv[index + 1];
    index += 1;
  }
  if (!/^[1-9]\d{0,19}$/.test(parsed['--business-id'] ?? '')) {
    throw new Error('A valid --business-id is required.');
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(parsed['--owner-email'] ?? '')) {
    throw new Error('A valid --owner-email is required.');
  }
  return {
    businessId: parsed['--business-id'],
    ownerEmail: parsed['--owner-email'].trim().toLowerCase(),
  };
}

async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Local Messenger connection is disabled in production.');
  }
  const input = argumentsFrom(process.argv.slice(2));
  const config = loadConfig();
  const messenger = config.messenger;
  if (!messenger.configured) {
    throw new Error(
      'Configure META_TEST_PAGE_ID, META_TEST_PAGE_ACCESS_TOKEN and CHANNEL_TOKEN_ENCRYPTION_KEY in backend/.env.',
    );
  }

  const meta = createMetaClient({ version: messenger.graphApiVersion });
  let page;
  try {
    page = await meta.verifyPage(messenger.testPageId, messenger.testPageAccessToken);
  } catch {
    throw new Error('Meta could not verify the configured Page token and Page ID.');
  }

  const db = createDatabasePool(config.database);
  try {
    const [owners] = await db.execute(
      `SELECT u.id FROM users u
        JOIN business_members m ON m.user_id=u.id
        JOIN businesses b ON b.id=m.business_id
       WHERE u.email=? AND u.status='active' AND m.business_id=?
         AND m.role='owner' AND m.status='active' AND b.status='active'`,
      [input.ownerEmail, input.businessId],
    );
    if (!owners[0]) {
      throw new Error('The supplied account is not an active owner of that business.');
    }
    const channelId = await withTransaction(db, async (conn) => {
      const id = await upsertVerifiedPage(conn, {
        businessId: input.businessId,
        pageId: page.id,
        displayName: page.name,
        encrypted: encryptPageToken(messenger.testPageAccessToken, messenger.tokenEncryptionKey),
      });
      await insertAuditLog(conn, {
        action: 'messenger.channel_connected',
        resourceType: 'channel',
        resourceId: id,
        businessId: input.businessId,
        actorUserId: String(owners[0].id),
        metadata: { platform: 'facebook_messenger' },
      });
      return id;
    });
    console.log(`Messenger Page connected to business ${input.businessId} (channel ${channelId}).`);
  } finally {
    await db.end();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
