import { businessParams } from '../storefront/storefront.schemas.js';
import {
  previewBody,
  promotionBody,
  promotionParams,
  promotionStatusBody,
} from './promotions.schemas.js';
import * as service from './promotions.service.js';

const actor = (req) => ({ userId: req.auth.userId, requestId: req.id });

/** Staff-only. Promotions change what a shopper pays, so only owners write them. */
export function promotionRoutes({ db }) {
  const base = '/businesses/:businessId/storefront/promotions';
  const route = (method, path, capability, schemas, handler) => ({
    method,
    path,
    access: 'business',
    capability,
    schemas,
    handler,
  });
  return [
    route('get', base, 'storefront.read', { params: businessParams }, async (req, res) => {
      res.json(await service.listPromotions(db, req.membership));
    }),
    route(
      'post',
      base,
      'storefront.manage',
      { params: businessParams, body: promotionBody },
      async (req, res) => {
        res
          .status(201)
          .json(await service.savePromotion(db, req.membership, actor(req), req.valid.body));
      },
    ),
    route(
      'post',
      `${base}/preview`,
      'storefront.read',
      { params: businessParams, body: previewBody },
      async (req, res) => {
        res.json(await service.previewQuote(db, req.membership, req.valid.body));
      },
    ),
    route(
      'put',
      `${base}/:promotionId`,
      'storefront.manage',
      { params: promotionParams, body: promotionBody },
      async (req, res) => {
        const { promotionId } = req.valid.params;
        res.json(
          await service.savePromotion(db, req.membership, actor(req), req.valid.body, promotionId),
        );
      },
    ),
    route(
      'patch',
      `${base}/:promotionId/status`,
      'storefront.manage',
      { params: promotionParams, body: promotionStatusBody },
      async (req, res) => {
        const { promotionId } = req.valid.params;
        res.json(
          await service.setPromotionStatus(
            db,
            req.membership,
            actor(req),
            promotionId,
            req.valid.body.status,
          ),
        );
      },
    ),
    route(
      'delete',
      `${base}/:promotionId`,
      'storefront.manage',
      { params: promotionParams },
      async (req, res) => {
        res.json(
          await service.deletePromotion(
            db,
            req.membership,
            actor(req),
            req.valid.params.promotionId,
          ),
        );
      },
    ),
  ];
}
