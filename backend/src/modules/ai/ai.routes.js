import { report, askCopilot } from './copilot.service.js';
import { rateLimit } from 'express-rate-limit';
import { AppError } from '../../shared/errors.js';
import { emptyBody } from '../auth/auth.schemas.js';
import {
  askBody,
  copilotBody,
  businessParams,
  conversationParams,
  knowledgeBody,
  knowledgeParams,
  knowledgePatchBody,
  settingsBody,
  testBody,
} from './ai.schemas.js';
import * as service from './ai.service.js';

const actor = (req) => ({ userId: req.auth.userId, requestId: req.id });

function generationLimit(limit) {
  return rateLimit({
    windowMs: 15 * 60_000,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => `ai-generate:${req.auth.userId}`,
    handler(req, res, next) {
      next(
        new AppError(429, 'RATE_LIMITED', 'Too many AI requests. Reply yourself or wait a moment.'),
      );
    },
  });
}

/**
 * AI reply suggestion routes. Owners configure; owners, managers and agents request drafts;
 * viewers are denied by the capability policy. Nothing here sends a message.
 * @param {{ db: import('../../db/pool.js').PgPool, config: import('../../config/env.js').AppConfig }} deps
 */
export function aiRoutes({ db, config }) {
  const limitGeneration = generationLimit(config.ai.userRequestsPer15Min);
  const base = '/businesses/:businessId';
  return [
    {
      method: 'get',
      path: base + '/ai/copilot',
      access: 'business',
      capability: 'orders.read',
      schemas: { params: businessParams },
      async handler(req, res) {
        res.json(await report(db, req.membership, actor(req)));
      },
    },
    {
      method: 'post',
      path: base + '/ai/copilot',
      access: 'business',
      capability: 'orders.read',
      limits: [limitGeneration],
      schemas: { params: businessParams, body: copilotBody },
      async handler(req, res) {
        res.json(await askCopilot(db, config, req.membership, actor(req), req.valid.body));
      },
    },
    {
      method: 'get',
      path: `${base}/ai/settings`,
      access: 'business',
      capability: 'ai.suggest',
      schemas: { params: businessParams },
      async handler(req, res) {
        res.json(await service.getSettings(db, config, req.membership));
      },
    },
    {
      method: 'patch',
      path: `${base}/ai/settings`,
      access: 'business',
      capability: 'ai.configure',
      schemas: { params: businessParams, body: settingsBody },
      async handler(req, res) {
        res.json(
          await service.updateSettings(db, config, req.membership, actor(req), req.valid.body),
        );
      },
    },
    {
      method: 'get',
      path: `${base}/ai/usage`,
      access: 'business',
      capability: 'ai.configure',
      schemas: { params: businessParams },
      async handler(req, res) {
        res.json(await service.usageToday(db, config, req.membership));
      },
    },
    {
      method: 'get',
      path: `${base}/ai/knowledge`,
      access: 'business',
      capability: 'ai.configure',
      schemas: { params: businessParams },
      async handler(req, res) {
        res.json(await service.listKnowledge(db, req.membership));
      },
    },
    {
      method: 'post',
      path: `${base}/ai/knowledge`,
      access: 'business',
      capability: 'ai.configure',
      schemas: { params: businessParams, body: knowledgeBody },
      async handler(req, res) {
        res
          .status(201)
          .json(await service.createKnowledge(db, req.membership, actor(req), req.valid.body));
      },
    },
    {
      method: 'patch',
      path: `${base}/ai/knowledge/:knowledgeId`,
      access: 'business',
      capability: 'ai.configure',
      schemas: { params: knowledgeParams, body: knowledgePatchBody },
      async handler(req, res) {
        res.json(
          await service.updateKnowledge(
            db,
            req.membership,
            actor(req),
            req.valid.params.knowledgeId,
            req.valid.body,
          ),
        );
      },
    },
    {
      method: 'delete',
      path: `${base}/ai/knowledge/:knowledgeId`,
      access: 'business',
      capability: 'ai.configure',
      schemas: { params: knowledgeParams },
      async handler(req, res) {
        await service.deleteKnowledge(db, req.membership, actor(req), req.valid.params.knowledgeId);
        res.status(204).end();
      },
    },
    {
      method: 'post',
      path: `${base}/conversations/:conversationId/ai-suggestion`,
      access: 'business',
      capability: 'ai.suggest',
      limits: [limitGeneration],
      schemas: { params: conversationParams, body: emptyBody },
      async handler(req, res) {
        res.json(
          await service.suggestReply(
            db,
            config,
            req.membership,
            actor(req),
            req.valid.params.conversationId,
          ),
        );
      },
    },
    {
      method: 'post',
      path: `${base}/ai/test`,
      access: 'business',
      capability: 'ai.configure',
      limits: [limitGeneration],
      schemas: { params: businessParams, body: testBody },
      async handler(req, res) {
        res.json(
          await service.testReply(db, config, req.membership, actor(req), req.valid.body.message),
        );
      },
    },
    {
      method: 'post',
      path: `${base}/ai/assistant`,
      access: 'business',
      // Owner only (user decision 2026-12-13): inventory questions, answered read-only.
      capability: 'ai.configure',
      limits: [limitGeneration],
      schemas: { params: businessParams, body: askBody },
      async handler(req, res) {
        res.json(
          await service.askAssistant(
            db,
            config,
            req.membership,
            actor(req),
            req.valid.body.question,
          ),
        );
      },
    },
  ];
}
