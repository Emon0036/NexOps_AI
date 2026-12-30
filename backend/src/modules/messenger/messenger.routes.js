import { rateLimit } from 'express-rate-limit';
import { AppError } from '../../shared/errors.js';
import { emptyBody } from '../auth/auth.schemas.js';
import {
  businessParams,
  channelParams,
  conversationParams,
  listQuery,
  scanModeBody,
  sendMessageBody,
  statusBody,
} from './messenger.schemas.js';
import { runAutopilot } from '../ai/ai.autopilot.js';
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
 * @param {{ db: import('../../db/pool.js').PgPool, config: import('../../config/env.js').AppConfig,
 *   realtime?: { io: import('socket.io').Server | null }, logger?: import('pino').Logger }} deps
 */
export function messengerRoutes({ db, config, realtime, logger }) {
  const limitSync = syncLimit();
  // A manual Sync hands genuinely new customer messages to the AI auto-pilot and refreshes
  // other open inboxes, exactly like a webhook delivery. Fire-and-forget: the HTTP response
  // must not wait for slow AI generation.
  const syncCallbacks = (businessId) => ({
    onConversationUpdated: ({ conversationId }) => {
      realtime?.io?.to(`inbox:${businessId}`).emit('inbox:updated', { businessId, conversationId });
    },
    onNewInbound: ({ conversationId, messageId }) => {
      runAutopilot({
        db,
        config,
        io: realtime?.io,
        logger,
        businessId,
        conversationId,
        triggerMessageId: messageId,
      }).catch((error) => {
        logger?.error(
          { code: /^[A-Z0-9_]{1,64}$/.test(error?.code ?? '') ? error.code : 'AUTOPILOT_ERROR' },
          'AI auto-pilot run failed',
        );
      });
    },
  });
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
        res.json(
          await service.syncChannel(
            db,
            config,
            req.membership,
            req.valid.params.channelId,
            syncCallbacks(req.membership.businessId),
          ),
        );
      },
    },
    {
      method: 'patch',
      path: '/businesses/:businessId/channels/:channelId/scan-mode',
      access: 'business',
      capability: 'inbox.manage',
      schemas: { params: channelParams, body: scanModeBody },
      async handler(req, res) {
        res.json(
          await service.setChannelScanMode(
            db,
            req.membership,
            actor(req),
            req.valid.params.channelId,
            req.valid.body.scanMode,
          ),
        );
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
      method: 'post',
      path: '/businesses/:businessId/conversations/:conversationId/unknown-delivery/acknowledge',
      access: 'business',
      capability: 'inbox.manage',
      schemas: { params: conversationParams, body: emptyBody },
      async handler(req, res) {
        res.json(
          await service.acknowledgeUnknownDelivery(
            db,
            req.membership,
            actor(req),
            req.valid.params.conversationId,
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
