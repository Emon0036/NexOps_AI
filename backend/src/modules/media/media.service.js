import { createHash } from 'node:crypto';
import { AppError } from '../../shared/errors.js';
import { newStorageKey, STORAGE_KEY_PATTERN } from '../../shared/storage/mediaStorage.js';
import { insertAuditLog } from '../audit/audit.repository.js';
import { inspectImage, IMAGE_TYPES } from './media.image.js';
import * as repo from './media.repository.js';

/** Bound on stored images per business, so one tenant cannot fill the disk. */
export const MAX_MEDIA_PER_BUSINESS = 1000;

const notFound = () => new AppError(404, 'NOT_FOUND', 'The requested resource was not found.');

export const adminMediaUrl = (businessId, mediaId) =>
  `/api/v1/businesses/${businessId}/media/${mediaId}/content`;
export const publicMediaUrl = (storageKey) => `/api/v1/media/${storageKey}`;

function mediaShape(row) {
  return {
    id: String(row.id),
    url: adminMediaUrl(row.business_id, row.id),
    mimeType: row.mime_type,
    byteSize: Number(row.byte_size),
    width: Number(row.width),
    height: Number(row.height),
  };
}

/**
 * Stores one uploaded image for a business. The body arrives as raw bytes (see media.routes.js).
 * @param {{ db: any, storage: import('../../shared/storage/mediaStorage.js').MediaStorage }} deps
 */
export async function uploadImage({ db, storage }, membership, actor, body, contentType) {
  const declared = String(contentType ?? '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (!Buffer.isBuffer(body) || !Object.hasOwn(IMAGE_TYPES, declared)) {
    throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Upload a JPEG, PNG or WebP image.');
  }
  if (body.length === 0) throw new AppError(400, 'EMPTY_UPLOAD', 'The file is empty.');
  const image = inspectImage(body, declared);

  if ((await repo.countMedia(db, membership.businessId)) >= MAX_MEDIA_PER_BUSINESS) {
    throw new AppError(409, 'MEDIA_LIMIT', 'This business has reached its image limit.');
  }

  const storageKey = newStorageKey(image.ext);
  await storage.put(storageKey, image.data);
  let id;
  try {
    id = await repo.insertMedia(db, {
      businessId: membership.businessId,
      storageKey,
      mimeType: image.mime,
      byteSize: image.data.length,
      width: image.width,
      height: image.height,
      sha256: createHash('sha256').update(image.data).digest('hex'),
      createdByUserId: actor.userId,
    });
    await insertAuditLog(db, {
      action: 'media.uploaded',
      resourceType: 'media',
      resourceId: id,
      businessId: membership.businessId,
      actorUserId: actor.userId,
      requestId: actor.requestId,
      metadata: { mimeType: image.mime, bytes: image.data.length },
    });
  } catch (error) {
    // Never leave a file without its database row.
    await storage.remove(storageKey).catch(() => {});
    throw error;
  }
  return mediaShape(await repo.findMedia(db, membership.businessId, id));
}

/** Reads a tenant's media file for its members (drafts included). */
export async function readTenantMedia({ db, storage }, membership, mediaId) {
  const row = await repo.findMedia(db, membership.businessId, mediaId);
  if (!row) throw notFound();
  const data = await storage.get(row.storage_key);
  if (!data) throw notFound();
  return { row, data };
}

/** Reads a media file for the public, only when a published store displays it. */
export async function readPublicMedia({ db, storage }, storageKey) {
  if (!STORAGE_KEY_PATTERN.test(storageKey)) throw notFound();
  const row = await repo.findPublicMedia(db, storageKey);
  if (!row) throw notFound();
  const data = await storage.get(row.storage_key);
  if (!data) throw notFound();
  return { row, data };
}

/** Sends image bytes with headers that stop the browser treating them as anything else. */
export function sendImage(res, { row, data }, cacheControl) {
  res.set({
    'Content-Type': row.mime_type,
    'Content-Length': String(data.length),
    'Cache-Control': cacheControl,
    'Content-Disposition': 'inline',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(data);
}
