import { rateLimit } from 'express-rate-limit';
import { AppError } from '../../shared/errors.js';
import { clearCustomerCookie, currentShopper } from '../storeAccounts/customerSession.js';
import {
  businessParams,
  chatParams,
  chatRefBody,
  sendBody,
  staffChatParams,
  staffListQuery,
  staffReplyBody,
  staffStatusBody,
  startBody,
  syncBody,
  tokenBody,
} from './webchat.schemas.js';
import * as service from './webchat.service.js';

const actor = (req) => ({ userId: req.auth.userId, name: req.auth.user.name, requestId: req.id });

/**
 * Website chat. Public routes (tenant from the published store slug; a guest chat from its token,
 * a signed-in shopper's chat from their store session, checked again on every request) sit
 * behind the app-wide Origin and CSRF checks with per-IP limits and no caching; the per-chat
 * message cap and the atomic per-business AI quota live in the service. Staff routes use the
 * inbox capabilities: agents and up read and reply, owners and managers delete.
 * @param {{ db: import('../../db/pool.js').PgPool, config: import('../../config/env.js').AppConfig, realtime?: { io: import('socket.io').Server | null } }} deps
 */
export function webChatRoutes({ db, config, realtime }) {
  const limit = (windowMs, max, message = 'Too many messages. Please wait a moment.') =>
    rateLimit({
      windowMs,
      limit: max,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler(req, res, next) {
        next(new AppError(429, 'RATE_LIMITED', message));
      },
    });
  const startLimit = limit(60_000, 30);
  const sendLimit = limit(60_000, 12);
  const syncLimit = limit(60_000, 40);
  const actionLimit = limit(60_000, 10);
  const staffReplyLimit = limit(60_000, 60);
  const noStore = (res) => res.set('Cache-Control', 'no-store');
  /** Who is asking right now, and the store address. A dead session cookie is removed. */
  async function visitor(req, res) {
    noStore(res);
    const { slug } = req.valid.params;
    const { customer, ended } = await currentShopper(db, config, req, slug);
    if (ended) clearCustomerCookie(res, config, slug);
    return { slug, customer };
  }
  const base = '/storefronts/:slug/chat';
  const staff = '/businesses/:businessId/web-chats';

  return [
    {
      method: 'post',
      path: base,
      access: 'public',
      limits: [startLimit],
      schemas: { params: chatParams, body: startBody },
      async handler(req, res) {
        const { slug, customer } = await visitor(req, res);
        res.json(await service.startChat(db, config, slug, req.valid.body, { customer }));
      },
    },
    {
      method: 'post',
      path: `${base}/messages`,
      access: 'public',
      limits: [sendLimit],
      schemas: { params: chatParams, body: sendBody },
      async handler(req, res) {
        const { slug, customer } = await visitor(req, res);
        const { status, body } = await service.sendChatMessage(db, config, slug, req.valid.body, {
          realtime,
          customer,
        });
        res.status(status).json(body);
      },
    },
    {
      method: 'post',
      path: `${base}/sync`,
      access: 'public',
      limits: [syncLimit],
      schemas: { params: chatParams, body: syncBody },
      async handler(req, res) {
        const { slug, customer } = await visitor(req, res);
        res.json(await service.syncChat(db, config, slug, req.valid.body, { customer }));
      },
    },
    {
      method: 'post',
      path: `${base}/handoff`,
      access: 'public',
      limits: [actionLimit],
      schemas: { params: chatParams, body: chatRefBody },
      async handler(req, res) {
        const { slug, customer } = await visitor(req, res);
        res.json(
          await service.requestHuman(db, config, slug, req.valid.body, { realtime, customer }),
        );
      },
    },
    {
      // Saves a guest chat to the signed-in account, only when the shopper asks for it.
      method: 'post',
      path: `${base}/attach`,
      access: 'public',
      limits: [actionLimit],
      schemas: { params: chatParams, body: tokenBody },
      async handler(req, res) {
        const { slug, customer } = await visitor(req, res);
        res.json(
          await service.attachChat(db, config, slug, req.valid.body, { realtime, customer }),
        );
      },
    },
    {
      method: 'post',
      path: `${base}/delete`,
      access: 'public',
      limits: [actionLimit],
      schemas: { params: chatParams, body: chatRefBody },
      async handler(req, res) {
        const { slug, customer } = await visitor(req, res);
        await service.deleteChat(db, config, slug, req.valid.body, { realtime, customer });
        res.status(204).end();
      },
    },

    // Staff support view
    {
      method: 'get',
      path: staff,
      access: 'business',
      capability: 'inbox.read',
      schemas: { params: businessParams, query: staffListQuery },
      async handler(req, res) {
        res.json(await service.listStaffChats(db, config, req.membership, req.valid.query.filter));
      },
    },
    {
      method: 'get',
      path: `${staff}/:chatId`,
      access: 'business',
      capability: 'inbox.read',
      schemas: { params: staffChatParams },
      async handler(req, res) {
        res.json(await service.getStaffChat(db, req.membership, req.valid.params.chatId));
      },
    },
    {
      method: 'post',
      path: `${staff}/:chatId/messages`,
      access: 'business',
      capability: 'inbox.reply',
      limits: [staffReplyLimit],
      schemas: { params: staffChatParams, body: staffReplyBody },
      async handler(req, res) {
        res
          .status(201)
          .json(
            await service.staffReply(
              db,
              req.membership,
              actor(req),
              req.valid.params.chatId,
              req.valid.body,
              { realtime },
            ),
          );
      },
    },
    {
      method: 'patch',
      path: `${staff}/:chatId`,
      access: 'business',
      capability: 'inbox.reply',
      schemas: { params: staffChatParams, body: staffStatusBody },
      async handler(req, res) {
        res.json(
          await service.setStaffStatus(
            db,
            req.membership,
            actor(req),
            req.valid.params.chatId,
            req.valid.body.status,
            { realtime },
          ),
        );
      },
    },
    {
      method: 'delete',
      path: `${staff}/:chatId`,
      access: 'business',
      capability: 'inbox.manage',
      schemas: { params: staffChatParams },
      async handler(req, res) {
        await service.deleteStaffChat(db, req.membership, actor(req), req.valid.params.chatId, {
          realtime,
        });
        res.status(204).end();
      },
    },
  ];
}
