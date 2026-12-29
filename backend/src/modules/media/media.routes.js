import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { AppError } from '../../shared/errors.js';
import { idSchema } from '../operations/operations.schemas.js';
import { IMAGE_TYPES } from './media.image.js';
import * as service from './media.service.js';

const actor = (req) => ({ userId: req.auth.userId, requestId: req.id });
const businessParams = z.strictObject({ businessId: idSchema });
const mediaParams = z.strictObject({ businessId: idSchema, mediaId: idSchema });
const publicParams = z.strictObject({ mediaKey: z.string().max(64) });

function limiter({ windowMs, limit, key, message }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    ...(key ? { keyGenerator: key } : {}),
    handler(req, res, next) {
      next(new AppError(429, 'RATE_LIMITED', message));
    },
  });
}

/**
 * Image upload and delivery. Uploads are raw bodies (Content-Type: image/jpeg|png|webp), parsed
 * only after authentication and permission checks.
 * @param {{ db: any, config: import('../../config/env.js').AppConfig, storage: import('../../shared/storage/mediaStorage.js').MediaStorage }} deps
 */
export function mediaRoutes({ db, config, storage }) {
  const deps = { db, storage };
  const rawImage = express.raw({
    type: Object.keys(IMAGE_TYPES),
    limit: config.media.maxUploadBytes,
  });
  const uploadLimit = limiter({
    windowMs: 15 * 60_000,
    limit: 60,
    key: (req) => `media-upload:${req.auth.userId}`,
    message: 'Too many uploads. Wait a few minutes and try again.',
  });
  // Public images have their own ceiling; the general API limit skips this path (see app.js),
  // because one catalog page loads many images.
  const publicLimit = limiter({
    windowMs: 60_000,
    limit: 1200,
    message: 'Too many requests. Please try again later.',
  });

  return [
    {
      method: 'post',
      path: '/businesses/:businessId/media',
      access: 'business',
      capability: 'products.write',
      limits: [uploadLimit],
      parsers: [rawImage],
      schemas: { params: businessParams },
      async handler(req, res) {
        const media = await service.uploadImage(
          deps,
          req.membership,
          actor(req),
          req.body,
          req.get('Content-Type'),
        );
        res.status(201).json({ media });
      },
    },
    {
      method: 'get',
      path: '/businesses/:businessId/media/:mediaId/content',
      access: 'business',
      capability: 'products.read',
      schemas: { params: mediaParams },
      async handler(req, res) {
        const file = await service.readTenantMedia(deps, req.membership, req.valid.params.mediaId);
        service.sendImage(res, file, 'private, max-age=3600');
      },
    },
    {
      method: 'get',
      path: '/media/:mediaKey',
      access: 'public',
      limits: [publicLimit],
      schemas: { params: publicParams },
      async handler(req, res) {
        const file = await service.readPublicMedia(deps, req.valid.params.mediaKey);
        // Short lifetime: an image disappears soon after its product or store is unpublished.
        service.sendImage(res, file, 'public, max-age=300');
      },
    },
  ];
}
