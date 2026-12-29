import { z } from 'zod';
import { businessParams, idSchema } from '../operations/operations.schemas.js';
import { remoteId, sku } from './adapters.js';
import { manage, receive } from './external.service.js';
import { overview } from './external.repository.js';

const woo = z.literal('woo'),
  custom = z.literal('custom'),
  provider = z.enum(['woo', 'custom']);
const page = z.coerce.number().int().min(1).max(100000).optional();
const body = z.union([
  z.strictObject({ action: z.literal('connect'), provider: custom }),
  z.strictObject({
    action: z.literal('connect'),
    provider: woo,
    origin: z.string().max(255),
    key: z.string().regex(/^ck_[a-zA-Z0-9]{40}$/),
    secret: z.string().regex(/^cs_[a-zA-Z0-9]{40}$/),
  }),
  z.strictObject({ action: z.literal('disconnect'), provider }),
  z.strictObject({
    action: z.literal('unmap'),
    provider,
    id: remoteId,
    variantId: remoteId.optional(),
    sku,
  }),
  z.strictObject({
    action: z.literal('preview'),
    provider: woo,
    page: z.number().int().min(1).max(500),
    // Lists this product's variants instead of products.
    productId: idSchema.optional(),
  }),
  z.strictObject({
    action: z.literal('map'),
    provider: custom,
    id: remoteId,
    variantId: remoteId.optional(),
    sku,
  }),
  z.strictObject({
    action: z.literal('map'),
    provider: woo,
    id: idSchema,
    variantId: idSchema.optional(),
    mode: z.enum(['map', 'import']),
    preview: z.string().regex(/^[a-f0-9]{64}$/),
  }),
  z.strictObject({ action: z.literal('reconcile'), provider: woo, id: idSchema }),
  // Fetches orders changed in the last seven days, 20 at a time, for webhooks that never arrived.
  z.strictObject({
    action: z.literal('sweep'),
    provider: woo,
    page: z.number().int().min(1).max(50),
  }),
  z.strictObject({ action: z.literal('replay'), provider, eventId: idSchema }),
]);
export function externalRoutes({ db, config }) {
  const admin = {
    path: '/businesses/:businessId/external-stores',
    access: 'business',
    capability: 'channels.manage',
  };
  const inbound = (provider, path) => ({
    method: 'post',
    path,
    access: 'public',
    async handler(req, res) {
      // WooCommerce sends a form-encoded ping when the webhook is first saved. No state change.
      if (
        provider === 'woo' &&
        req.is('application/x-www-form-urlencoded') &&
        Buffer.isBuffer(req.body) &&
        /^webhook_id=\d+$/.test(req.body.toString())
      )
        return res.sendStatus(204);
      if (!req.is('application/json')) return res.sendStatus(415);
      res.status(202).json(await receive(db, config, req, provider));
    },
  });
  return [
    {
      ...admin,
      method: 'get',
      schemas: {
        params: businessParams,
        query: z.strictObject({ eventPage: page, mappingPage: page }),
      },
      async handler(req, res) {
        res.json(await overview(db, config, req.membership.businessId, req.valid.query));
      },
    },
    {
      ...admin,
      method: 'post',
      schemas: { params: businessParams, body },
      async handler(req, res) {
        res.set('Cache-Control', 'no-store').json(await manage(db, config, req));
      },
    },
    inbound('custom', '/external/orders'),
    inbound('woo', '/webhooks/woocommerce'),
  ];
}
