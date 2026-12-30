import { pingDatabase } from '../../db/pool.js';

/**
 * Public liveness and readiness probes. Deliberately minimal: no version, environment, uptime or
 * dependency details, so they reveal nothing useful to an attacker.
 * @param {{ db: import('../../db/pool.js').PgPool }} deps
 * @returns {import('../../routing/registerRoutes.js').RouteDefinition[]}
 */
export function healthRoutes({ db }) {
  return [
    {
      method: 'get',
      path: '/health',
      access: 'public',
      handler(req, res) {
        res.set('Cache-Control', 'no-store').json({ status: 'ok' });
      },
    },
    {
      // 200 only when the database answers; 503 otherwise. The reason is logged, not returned.
      method: 'get',
      path: '/health/ready',
      access: 'public',
      async handler(req, res) {
        const ready = await pingDatabase(db, { logger: req.log });
        res
          .status(ready ? 200 : 503)
          .set('Cache-Control', 'no-store')
          .json({ status: ready ? 'ready' : 'unavailable' });
      },
    },
  ];
}
