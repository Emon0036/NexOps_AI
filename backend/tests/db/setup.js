import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Locally TEST_DATABASE_URL comes from the ignored backend/.env; CI sets real environment variables.
const envFile = fileURLToPath(new URL('../../.env', import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);
