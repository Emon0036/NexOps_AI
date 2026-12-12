import { rateLimit } from 'express-rate-limit';
import { AppError } from '../../shared/errors.js';
import { emptyBody } from '../auth/auth.schemas.js';
import {
  businessParams,
  channelParams,
  conversationParams,
  listQuery,
  sendMessageBody,
  statusBody,
} from './messenger.schemas.js';
import * as service from './messenger.service.js';

const actor = (req) => ({
  userId: req.auth.userId,
  name: req.auth.user.name,
  requestId: req.id,
});

function syncLimit() {
  return rateLimit({
    windowMs: 15 * 60_000,
    limit: 10,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => `messenger-sync:${req.auth.userId}`,
    handler(req, res, next) {
      next(new AppError(429, 'RATE_LIMITED', 'Too many sync requests. Please wait and try again.'));
    },
  });
}

/**
 * Messenger routes receive membership and capabilities from the shared route registry.
 * @param {{ db: import('mysql2/promise').Pool, config: import('../../config/env.js').AppConfig }} deps
 */
export function messengerRoutes({ db, config }) {
  const limitSync = syncLimit();
  return [
    {
      method: 'get',
      path: '/businesses/:businessId/channels',
      access: 'business',
      capability: 'channels.read',
      schemas: { params: businessParams },
      async handler(req, res) {
        res.json(await service.listChannels(db, req.membership, config));
      },
    },
    {
      method: 'post',
      path: '/businesses/:businessId/channels/:channelId/sync',
      access: 'business',
      capability: 'inbox.manage',
      limits: [limitSync],
      schemas: { params: channelParams, body: emptyBody },
      async handler(req, res) {
        res.json(await service.syncChannel(db, config, req.membership, req.valid.params.channelId));
      },
    },
    {
      method: 'delete',
      path: '/businesses/:businessId/channels/:channelId',
      access: 'business',
      capability: 'channels.manage',
      schemas: { params: channelParams },
      async handler(req, res) {
        await service.disconnectChannel(
          db,
          config,
          req.membership,
          actor(req),
          req.valid.params.channelId,
        );
        res.status(204).end();
      },
    },
    {
      method: 'get',
      path: '/businesses/:businessId/conversations',
      access: 'business',
      capability: 'inbox.read',
      schemas: { params: businessParams, query: listQuery },
      async handler(req, res) {
        res.json(await service.listConversations(db, req.membership, req.valid.query));
      },
    },
    {
      method: 'get',
      path: '/businesses/:businessId/conversations/:conversationId/messages',
      access: 'business',
      capability: 'inbox.read',
      schemas: { params: conversationParams },
      async handler(req, res) {
        res.json(await service.getMessages(db, req.membership, req.valid.params.conversationId));
      },
    },
    {
      method: 'post',
      path: '/businesses/:businessId/conversations/:conversationId/messages',
      access: 'business',
      capability: 'inbox.reply',
      schemas: { params: conversationParams, body: sendMessageBody },
      async handler(req, res) {
        res
          .status(201)
          .json(
            await service.sendMessage(
              db,
              config,
              req.membership,
              actor(req),
              req.valid.params.conversationId,
              req.valid.body,
            ),
          );
      },
    },
    {
      method: 'patch',
      path: '/businesses/:businessId/conversations/:conversationId/status',
      access: 'business',
      capability: 'inbox.manage',
      schemas: { params: conversationParams, body: statusBody },
      async handler(req, res) {
        res.json(
          await service.setConversationStatus(
            db,
            req.membership,
            actor(req),
            req.valid.params.conversationId,
            req.valid.body.status,
          ),
        );
      },
    },
  ];
}
