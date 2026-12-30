import { isLoopbackHost } from '../config/database.js';

/**
 * Refuses any test-database target that could be real data. Tests drop and recreate tables, so
 * the target must be a local server, a database whose name ends in `_test`, and not the app's
 * own database. Throws with a message naming the rule (never credentials).
 *
 * @param {import('../config/database.js').DatabaseConfig} test   The TEST_DATABASE_URL settings.
 * @param {import('../config/database.js').DatabaseConfig} [app]  The DATABASE_URL settings, if any.
 */
export function assertSafeTestDatabase(test, app) {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to use a test database while NODE_ENV=production');
  }
  if (/neon\.tech$/i.test(test.host) || !isLoopbackHost(test.host)) {
    throw new Error(
      'TEST_DATABASE_URL must be a local server (localhost, 127.0.0.1 or ::1), never Neon',
    );
  }
  if (!/_test$/.test(test.database)) {
    throw new Error("TEST_DATABASE_URL database name must end with '_test'");
  }
  if (
    app &&
    app.database.toLowerCase() === test.database.toLowerCase() &&
    (app.host.toLowerCase() === test.host.toLowerCase() ||
      (isLoopbackHost(app.host) && isLoopbackHost(test.host))) &&
    app.port === test.port
  ) {
    throw new Error('TEST_DATABASE_URL must point to a different database than DATABASE_URL');
  }
}
