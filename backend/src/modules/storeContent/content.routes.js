import { rateLimit } from 'express-rate-limit';
import { AppError } from '../../shared/errors.js';
import { createMailer } from '../../shared/mail/mailer.js';
import { emailSchema } from '../auth/auth.schemas.js';
import { businessParams, publicStoreParams } from '../storefront/storefront.schemas.js';
import * as s from './content.schemas.js';
import * as service from './content.service.js';

const actor = (req) => ({ userId: req.auth.userId, requestId: req.id });

/**
 * Reviews, questions, content, contact and newsletter (Commerce 2.2 E02B). Public writes go
 * through the app-wide Origin and CSRF checks and have their own per-IP limits.
 */
export function storeContentRoutes({ db, config, mailer, logger }) {
  const deps = { db, config, logger, mailer: mailer ?? createMailer(config.mail, logger) };
  const limit = (windowMs, max, options = {}) =>
    rateLimit({
      ...options,
      windowMs,
      limit: max,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler(req, res, next) {
        next(new AppError(429, 'RATE_LIMITED', 'Too many requests. Please try again later.'));
      },
    });
  const readLimit = limit(60_000, 120);
  const postLimit = limit(600_000, 20);
  const linkLimit = limit(600_000, 30);
  // Sign-up sends mail to an address the caller may not own, so each address has its own limit
  // too. It applies whatever the address's state, so it reveals nothing about the list.
  const addressLimit = limit(60 * 60_000, 3, {
    keyGenerator(req) {
      const parsed = emailSchema.safeParse(req.body?.email);
      return `newsletter:${req.params.slug}:${parsed.success ? parsed.data : 'invalid'}`;
    },
  });

  const shop = '/storefronts/:slug';
  const open = (method, path, limiter, schemas, handler) => ({
    method,
    path: `${shop}${path}`,
    access: 'public',
    limits: [limiter].flat(),
    schemas,
    async handler(req, res) {
      res.set('Cache-Control', 'no-store');
      await handler(req, res);
    },
  });
  const posted = { params: publicStoreParams };

  const admin = '/businesses/:businessId/storefront';
  const staff = (method, path, capability, schemas, handler) => ({
    method,
    path: `${admin}${path}`,
    access: 'business',
    capability,
    schemas: { params: businessParams, ...schemas },
    async handler(req, res) {
      res.set('Cache-Control', 'no-store');
      await handler(req, res);
    },
  });

  return [
    open(
      'get',
      '/products/:productSlug/community',
      readLimit,
      { params: s.publicProductParams },
      async (req, res) => {
        res.json(
          await service.getCommunity(db, req.valid.params.slug, req.valid.params.productSlug),
        );
      },
    ),
    open(
      'post',
      '/products/:productSlug/questions',
      postLimit,
      { params: s.publicProductParams, body: s.questionBody },
      async (req, res) => {
        const { slug, productSlug } = req.valid.params;
        res.status(202).json(await service.askQuestion(db, slug, productSlug, req.valid.body));
      },
    ),
    open(
      'post',
      '/reviews/items',
      linkLimit,
      { ...posted, body: s.reviewItemsBody },
      async (req, res) => {
        res.json(await service.reviewableItems(db, req.valid.params.slug, req.valid.body.token));
      },
    ),
    open('post', '/reviews', postLimit, { ...posted, body: s.reviewBody }, async (req, res) => {
      res.status(202).json(await service.submitReview(db, req.valid.params.slug, req.valid.body));
    }),
    open('get', '/content', readLimit, { params: publicStoreParams }, async (req, res) => {
      res.json(await service.getPublicContent(db, req.valid.params.slug));
    }),
    open(
      'get',
      '/content/journal/:entrySlug',
      readLimit,
      { params: s.publicEntryParams },
      async (req, res) => {
        res.json(
          await service.getPublicPost(db, req.valid.params.slug, req.valid.params.entrySlug),
        );
      },
    ),
    open('post', '/contact', postLimit, { ...posted, body: s.contactBody }, async (req, res) => {
      res
        .status(202)
        .json(await service.sendContactMessage(db, req.valid.params.slug, req.valid.body));
    }),
    open(
      'post',
      '/newsletter',
      [postLimit, addressLimit],
      { ...posted, body: s.newsletterBody },
      async (req, res) => {
        res.status(202).json(await service.subscribe(deps, req.valid.params.slug, req.valid.body));
      },
    ),
    open(
      'post',
      '/newsletter/confirm',
      linkLimit,
      { ...posted, body: s.newsletterTokenBody },
      async (req, res) => {
        res.json(
          await service.confirmSubscription(db, req.valid.params.slug, req.valid.body.token),
        );
      },
    ),
    open(
      'post',
      '/newsletter/unsubscribe',
      linkLimit,
      { ...posted, body: s.newsletterTokenBody },
      async (req, res) => {
        res.json(await service.unsubscribe(db, req.valid.params.slug, req.valid.body.token));
      },
    ),

    staff('get', '/content', 'storefront.read', {}, async (req, res) => {
      res.json(await service.listContent(db, req.membership));
    }),
    staff('post', '/content', 'storefront.edit', { body: s.contentBody }, async (req, res) => {
      res
        .status(201)
        .json(await service.saveContent(db, req.membership, actor(req), req.valid.body));
    }),
    staff(
      'put',
      '/content/:entryId',
      'storefront.edit',
      { params: s.entryParams, body: s.contentBody },
      async (req, res) => {
        const { entryId } = req.valid.params;
        res.json(
          await service.saveContent(db, req.membership, actor(req), req.valid.body, entryId),
        );
      },
    ),
    staff(
      'patch',
      '/content/:entryId/status',
      'storefront.publish',
      { params: s.entryParams, body: s.contentStatusBody },
      async (req, res) => {
        const { entryId } = req.valid.params;
        res.json(
          await service.setContentStatus(
            db,
            req.membership,
            actor(req),
            entryId,
            req.valid.body.status,
          ),
        );
      },
    ),
    staff(
      'delete',
      '/content/:entryId',
      'storefront.edit',
      { params: s.entryParams },
      async (req, res) => {
        res.json(
          await service.deleteContent(db, req.membership, actor(req), req.valid.params.entryId),
        );
      },
    ),

    staff('get', '/reviews', 'storefront.read', { query: s.statusQuery }, async (req, res) => {
      res.json(await service.listReviews(db, req.membership, req.valid.query));
    }),
    staff(
      'patch',
      '/reviews/:reviewId',
      'products.write',
      { params: s.reviewParams, body: s.reviewUpdateBody },
      async (req, res) => {
        const { reviewId } = req.valid.params;
        res.json(
          await service.moderateReview(db, req.membership, actor(req), reviewId, req.valid.body),
        );
      },
    ),
    staff('get', '/questions', 'storefront.read', { query: s.statusQuery }, async (req, res) => {
      res.json(await service.listQuestions(db, req.membership, req.valid.query));
    }),
    staff(
      'patch',
      '/questions/:questionId',
      'products.write',
      { params: s.questionParams, body: s.questionUpdateBody },
      async (req, res) => {
        const { questionId } = req.valid.params;
        res.json(
          await service.moderateQuestion(
            db,
            req.membership,
            actor(req),
            questionId,
            req.valid.body,
          ),
        );
      },
    ),
    staff('get', '/contact-messages', 'inbox.read', { query: s.statusQuery }, async (req, res) => {
      res.json(await service.listMessages(db, req.membership, req.valid.query));
    }),
    staff(
      'patch',
      '/contact-messages/:messageId',
      'inbox.reply',
      { params: s.messageParams, body: s.messageUpdateBody },
      async (req, res) => {
        const { messageId } = req.valid.params;
        res.json(
          await service.setMessageStatus(
            db,
            req.membership,
            actor(req),
            messageId,
            req.valid.body.status,
          ),
        );
      },
    ),
    staff(
      'delete',
      '/contact-messages/:messageId',
      'inbox.manage',
      { params: s.messageParams },
      async (req, res) => {
        res.json(
          await service.deleteMessage(db, req.membership, actor(req), req.valid.params.messageId),
        );
      },
    ),
    staff('get', '/newsletter', 'storefront.read', {}, async (req, res) => {
      res.json(await service.newsletterSummary(deps, req.membership));
    }),
  ];
}
