import { rateLimit } from 'express-rate-limit';
import { AppError } from '../../shared/errors.js';
import { XLSX_TYPE } from '../../shared/xlsx.js';
import {
  accountsQuery,
  businessParams,
  cancellationsQuery,
  exportBody,
  exportParams,
  periodQuery,
} from './records.schemas.js';
import * as service from './records.service.js';

const actor = (req) => ({ userId: req.auth.userId, requestId: req.id });

/**
 * Lists of registered accounts, cancellations, sold and defective products, and their downloads.
 * All of them name people or whole-business figures, so agents and viewers are refused.
 * @param {{ db: import('../../db/pool.js').PgPool }} deps
 */
export function recordsRoutes({ db }) {
  const base = '/businesses/:businessId';
  // A download reads the whole business at once, so one person cannot ask for them in a loop.
  const limitDownloads = rateLimit({
    windowMs: 15 * 60_000,
    limit: 40,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => `export:${req.auth.userId}`,
    handler(req, res, next) {
      next(new AppError(429, 'RATE_LIMITED', 'Too many downloads. Try again in a few minutes.'));
    },
  });
  const list = (path, capability, query, load) => ({
    method: 'get',
    path: `${base}/${path}`,
    access: 'business',
    capability,
    schemas: { params: businessParams, query },
    async handler(req, res) {
      res.json(await load(db, req.membership, req.valid.query));
    },
  });
  return [
    list('customer-accounts', 'accounts.read', accountsQuery, service.listAccounts),
    list('cancellations', 'accounts.read', cancellationsQuery, service.listCancellations),
    list('sold-products', 'finance.read', periodQuery, service.listSoldProducts),
    list('defects', 'inventory.read', periodQuery, service.listDefects),
    {
      // POST, not GET: it writes an audit entry, and the CSRF check keeps other sites from
      // starting downloads of customer data.
      method: 'post',
      path: `${base}/exports/:kind`,
      access: 'business',
      capability: 'data.export',
      limits: [limitDownloads],
      schemas: { params: exportParams, body: exportBody },
      async handler(req, res) {
        const { kind } = req.valid.params;
        const file = await service.exportFile(db, req.membership, actor(req), kind, req.valid.body);
        res
          .set('Cache-Control', 'no-store')
          .set('Content-Disposition', `attachment; filename="${kind}.xlsx"`)
          .type(XLSX_TYPE)
          .send(file);
      },
    },
  ];
}
