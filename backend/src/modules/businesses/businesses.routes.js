import { rateLimit } from 'express-rate-limit';
import { AppError } from '../../shared/errors.js';
import { emptyBody } from '../auth/auth.schemas.js';
import {
  businessParams,
  changeRoleBody,
  createBusinessBody,
  invitationParams,
  inviteMemberBody,
  memberParams,
  myInvitationParams,
  updateBusinessBody,
} from './businesses.schemas.js';
import * as service from './businesses.service.js';

const HOUR = 60 * 60_000;

/** Per-user limiter returning the standard 429 envelope (in memory, see SECURITY.md). */
function perUserLimit(name, limit) {
  return rateLimit({
    windowMs: HOUR,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => `${name}:${req.auth.userId}`,
    handler(req, res, next) {
      next(new AppError(429, 'RATE_LIMITED', 'Too many attempts. Please wait and try again.'));
    },
  });
}

/** @param {import('express').Request} req */
const actor = (req) => ({
  userId: req.auth.userId,
  email: req.auth.user.email,
  requestId: req.id,
});

/**
 * Workspace routes: the caller's businesses, business profile and overview, team management and
 * the caller's own invitations. Tenant routes rely on the registry for membership (404) and
 * capability (403) checks before any handler runs.
 * @param {{ db: import('../../db/pool.js').PgPool }} deps
 * @returns {import('../../routing/registerRoutes.js').RouteDefinition[]}
 */
export function businessRoutes({ db }) {
  const createLimit = perUserLimit('business-create', 20);
  const inviteLimit = perUserLimit('member-invite', 50);

  return [
    {
      method: 'get',
      path: '/businesses',
      access: 'authenticated',
      async handler(req, res) {
        res.json({ businesses: await service.listBusinesses(db, actor(req)) });
      },
    },
    {
      method: 'post',
      path: '/businesses',
      access: 'authenticated',
      limits: [createLimit],
      schemas: { body: createBusinessBody },
      async handler(req, res) {
        const business = await service.createBusiness(db, actor(req), req.valid.body);
        res.status(201).json({ business });
      },
    },
    {
      method: 'get',
      path: '/businesses/:businessId',
      access: 'business',
      capability: 'business.read',
      schemas: { params: businessParams },
      async handler(req, res) {
        res.json({ business: await service.getBusiness(db, req.membership) });
      },
    },
    {
      method: 'patch',
      path: '/businesses/:businessId',
      access: 'business',
      capability: 'business.update',
      schemas: { params: businessParams, body: updateBusinessBody },
      async handler(req, res) {
        const business = await service.updateBusiness(
          db,
          req.membership,
          actor(req),
          req.valid.body,
        );
        res.json({ business });
      },
    },
    {
      method: 'get',
      path: '/businesses/:businessId/overview',
      access: 'business',
      capability: 'overview.read',
      schemas: { params: businessParams },
      async handler(req, res) {
        res.json(await service.getOverview(db, req.membership));
      },
    },
    {
      method: 'get',
      path: '/businesses/:businessId/members',
      access: 'business',
      capability: 'team.read',
      schemas: { params: businessParams },
      async handler(req, res) {
        res.json(await service.listTeam(db, req.membership));
      },
    },
    {
      method: 'post',
      path: '/businesses/:businessId/members',
      access: 'business',
      capability: 'team.manage',
      limits: [inviteLimit],
      schemas: { params: businessParams, body: inviteMemberBody },
      async handler(req, res) {
        const invitation = await service.inviteMember(
          db,
          req.membership,
          actor(req),
          req.valid.body,
        );
        res.status(201).json({ invitation });
      },
    },
    {
      method: 'patch',
      path: '/businesses/:businessId/members/:userId',
      access: 'business',
      capability: 'team.manage',
      schemas: { params: memberParams, body: changeRoleBody },
      async handler(req, res) {
        const member = await service.changeMemberRole(
          db,
          req.membership,
          actor(req),
          req.valid.params.userId,
          req.valid.body.role,
        );
        res.json({ member });
      },
    },
    {
      method: 'delete',
      path: '/businesses/:businessId/members/:userId',
      access: 'business',
      capability: 'team.manage',
      schemas: { params: memberParams },
      async handler(req, res) {
        await service.removeMember(db, req.membership, actor(req), req.valid.params.userId);
        res.status(204).end();
      },
    },
    {
      method: 'delete',
      path: '/businesses/:businessId/invitations/:invitationId',
      access: 'business',
      capability: 'team.manage',
      schemas: { params: invitationParams },
      async handler(req, res) {
        await service.revokeInvitation(
          db,
          req.membership,
          actor(req),
          req.valid.params.invitationId,
        );
        res.status(204).end();
      },
    },
    {
      method: 'get',
      path: '/invitations',
      access: 'authenticated',
      async handler(req, res) {
        res.json({ invitations: await service.listMyInvitations(db, actor(req)) });
      },
    },
    {
      method: 'post',
      path: '/invitations/:invitationId/accept',
      access: 'authenticated',
      schemas: { params: myInvitationParams, body: emptyBody },
      async handler(req, res) {
        const business = await service.acceptInvitation(
          db,
          actor(req),
          req.valid.params.invitationId,
        );
        res.json({ business });
      },
    },
    {
      method: 'post',
      path: '/invitations/:invitationId/decline',
      access: 'authenticated',
      schemas: { params: myInvitationParams, body: emptyBody },
      async handler(req, res) {
        await service.declineInvitation(db, actor(req), req.valid.params.invitationId);
        res.status(204).end();
      },
    },
  ];
}
