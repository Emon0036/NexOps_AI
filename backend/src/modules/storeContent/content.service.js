import { randomBytes } from 'node:crypto';
import { withTransaction } from '../../db/pool.js';
import { AppError } from '../../shared/errors.js';
import { hasCapability } from '../../shared/security/permissions.js';
import { hashToken, randomToken } from '../../shared/security/tokens.js';
import { insertAuditLog } from '../audit/audit.repository.js';
import { findTrackedOrder } from '../storefront/checkout.repository.js';
import { findPublicProduct, findPublishedStore } from '../storefront/storefront.repository.js';
import * as repo from './content.repository.js';

/**
 * Reviews, product questions, published pages, the contact form and the newsletter
 * (Commerce 2.2 E02B). Public functions take the store from a published slug; staff functions
 * from the membership. Nothing a visitor writes is shown before a staff member publishes it.
 */

const HOUR = 60 * 60_000;
/** Tokens are stored as hex SHA-256 in CHAR(64) columns. */
const digest = (token) => hashToken(token).toString('hex');
export const CONFIRM_TTL_MS = 48 * HOUR;
/** Unmoderated posts a store can hold; beyond this, new ones are refused (abuse ceiling). */
export const MAX_PENDING = 500;

const notFound = () => new AppError(404, 'NOT_FOUND', 'The requested resource was not found.');
const queueFull = () =>
  new AppError(429, 'RATE_LIMITED', 'This store cannot take more posts right now.');

async function requireStore(db, slug) {
  const row = await findPublishedStore(db, slug);
  if (!row) throw notFound();
  return {
    businessId: String(row.business_id),
    slug: row.slug,
    name: row.display_name || row.business_name,
  };
}

const audit = (conn, businessId, actor, action, resourceType, id, metadata = {}) =>
  insertAuditLog(conn, {
    action,
    resourceType,
    resourceId: id,
    businessId,
    actorUserId: actor?.userId ?? null,
    requestId: actor?.requestId,
    metadata,
  });

const iso = (value) => (value ? new Date(value).toISOString() : null);

// ---------------------------------------------------------------------------------------------
// Reviews and questions: public

export async function getCommunity(db, slug, productSlug) {
  const store = await requireStore(db, slug);
  const product = await findPublicProduct(db, store.businessId, productSlug);
  if (!product) throw notFound();
  const [counts, reviews, questions] = await Promise.all([
    repo.ratingCounts(db, store.businessId, product),
    repo.publishedReviews(db, store.businessId, product, 20),
    repo.publishedQuestions(db, store.businessId, product, 20),
  ]);
  const count = counts.reduce((sum, r) => sum + Number(r.total), 0);
  const points = counts.reduce((sum, r) => sum + r.rating * Number(r.total), 0);
  return {
    rating: {
      count,
      average: count ? Math.round((points / count) * 10) / 10 : null,
      distribution: [5, 4, 3, 2, 1].map((stars) => ({
        stars,
        count: Number(counts.find((r) => r.rating === stars)?.total ?? 0),
      })),
    },
    reviews: reviews.map(repo.reviewShape),
    questions: questions.map((q) => ({
      id: String(q.id),
      name: q.author_name,
      question: q.question,
      answer: q.answer ?? null,
      date: iso(q.created_at),
    })),
  };
}

export async function askQuestion(db, slug, productSlug, input) {
  const store = await requireStore(db, slug);
  const product = await findPublicProduct(db, store.businessId, productSlug);
  if (!product) throw notFound();
  if (input.website) return { received: true };
  const [[{ pending }]] = await db.execute(
    "SELECT COUNT(*) AS pending FROM product_questions WHERE business_id = ? AND status = 'pending'",
    [store.businessId],
  );
  if (Number(pending) >= MAX_PENDING) throw queueFull();
  await db.execute(
    `INSERT INTO product_questions
       (business_id, source_business_id, product_id, author_name, question)
     VALUES (?, ?, ?, ?, ?)`,
    [store.businessId, product.source_id, product.id, input.name, input.question],
  );
  return { received: true };
}

/**
 * The delivered order behind a tracking link. The link is the buyer's proof of purchase: names,
 * phone numbers and email addresses are never used to decide who bought something.
 */
async function deliveredOrder(db, slug, token) {
  const order = await findTrackedOrder(db, slug, digest(token));
  if (!order) throw notFound();
  return order;
}

async function orderLines(db, order) {
  const [rows] = await db.execute(
    `SELECT i.id, i.product_id, i.product_name, r.id AS review_id,
            COALESCE(i.source_business_id, i.business_id) AS source_id
       FROM order_items i LEFT JOIN product_reviews r ON r.order_item_id = i.id
      WHERE i.business_id = ? AND i.order_id = ? ORDER BY i.id`,
    [order.business_id, order.id],
  );
  return rows;
}

export async function reviewableItems(db, slug, token) {
  const order = await deliveredOrder(db, slug, token);
  if (order.status !== 'delivered') return { delivered: false, items: [] };
  return {
    delivered: true,
    items: (await orderLines(db, order)).map((line) => ({
      itemId: String(line.id),
      name: line.product_name,
      reviewed: Boolean(line.review_id),
    })),
  };
}

export async function submitReview(db, slug, input) {
  const order = await deliveredOrder(db, slug, input.token);
  if (order.status !== 'delivered')
    throw new AppError(409, 'NOT_DELIVERED', 'You can review this order once it is delivered.');
  const line = (await orderLines(db, order)).find((l) => String(l.id) === input.itemId);
  if (!line) throw notFound();
  try {
    await db.execute(
      `INSERT INTO product_reviews
         (business_id, order_id, order_item_id, source_business_id, product_id, rating,
          author_name, body)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        order.business_id,
        order.id,
        line.id,
        line.source_id,
        line.product_id,
        input.rating,
        input.name,
        input.body,
      ],
    );
  } catch (error) {
    if (error?.code === 'ER_DUP_ENTRY')
      throw new AppError(409, 'ALREADY_REVIEWED', 'You have already reviewed this item.');
    throw error;
  }
  return { received: true };
}

// ---------------------------------------------------------------------------------------------
// Reviews and questions: moderation

export async function listReviews(db, m, { status }) {
  const [rows] = await db.execute(
    `SELECT r.id, r.rating, r.author_name, r.body, r.status, r.owner_response, r.created_at,
            i.product_name
       FROM product_reviews r JOIN order_items i ON i.id = r.order_item_id
      WHERE r.business_id = ? ${status ? 'AND r.status = ?' : ''}
      ORDER BY r.status = 'pending' DESC, r.created_at DESC, r.id DESC LIMIT 100`,
    status ? [m.businessId, status] : [m.businessId],
  );
  return {
    reviews: rows.map((r) => ({
      ...repo.reviewShape(r),
      product: r.product_name,
      status: r.status,
    })),
  };
}

export async function listQuestions(db, m, { status }) {
  const [rows] = await db.execute(
    `SELECT q.id, q.author_name, q.question, q.answer, q.status, q.created_at,
            p.name AS product_name
       FROM product_questions q
       JOIN products p ON p.business_id = q.source_business_id AND p.id = q.product_id
      WHERE q.business_id = ? ${status ? 'AND q.status = ?' : ''}
      ORDER BY q.status = 'pending' DESC, q.created_at DESC, q.id DESC LIMIT 100`,
    status ? [m.businessId, status] : [m.businessId],
  );
  return {
    questions: rows.map((q) => ({
      id: String(q.id),
      name: q.author_name,
      question: q.question,
      answer: q.answer ?? null,
      status: q.status,
      product: q.product_name,
      date: iso(q.created_at),
    })),
  };
}

/** `changes` maps column names (fixed by the caller) to values. */
async function update(conn, table, businessId, id, changes) {
  const names = Object.keys(changes);
  const [result] = await conn.execute(
    `UPDATE ${table} SET ${names.map((n) => `${n} = ?`).join(', ')}
      WHERE business_id = ? AND id = ?`,
    [...Object.values(changes), businessId, id],
  );
  if (!result.affectedRows) throw notFound();
}

export async function moderateReview(db, m, actor, id, input) {
  const changes = {};
  if (input.status) changes.status = input.status;
  if (input.response !== undefined) {
    changes.owner_response = input.response;
    changes.responded_at = input.response ? new Date() : null;
  }
  await withTransaction(db, async (conn) => {
    await update(conn, 'product_reviews', m.businessId, id, changes);
    await audit(conn, m.businessId, actor, 'review.moderated', 'product_review', id, {
      status: input.status ?? 'unchanged',
    });
  });
  return listReviews(db, m, {});
}

export async function moderateQuestion(db, m, actor, id, input) {
  const changes = {};
  if (input.status) changes.status = input.status;
  if (input.answer !== undefined) {
    changes.answer = input.answer;
    changes.answered_at = input.answer ? new Date() : null;
  }
  await withTransaction(db, async (conn) => {
    await update(conn, 'product_questions', m.businessId, id, changes);
    await audit(conn, m.businessId, actor, 'question.moderated', 'product_question', id, {
      status: input.status ?? 'unchanged',
    });
  });
  return listQuestions(db, m, {});
}

// ---------------------------------------------------------------------------------------------
// Published pages, FAQ and journal

const entryShape = (row) => ({
  id: String(row.id),
  kind: row.kind,
  slug: row.slug,
  title: row.title,
  body: row.body,
  position: row.position,
  status: row.status,
  publishedAt: iso(row.published_at),
});

export async function listContent(db, m) {
  const [rows] = await db.execute(
    'SELECT * FROM store_content WHERE business_id = ? ORDER BY kind, position, id LIMIT 200',
    [m.businessId],
  );
  return { entries: rows.map(entryShape) };
}

export async function saveContent(db, m, actor, input, id = null) {
  // FAQ entries have no page of their own, so their address is generated.
  const slug =
    input.kind === 'about' ? 'about' : (input.slug ?? `faq-${randomBytes(5).toString('hex')}`);
  try {
    await withTransaction(db, async (conn) => {
      let entryId = id;
      if (id) {
        const [rows] = await conn.execute(
          'SELECT kind, slug, status FROM store_content WHERE business_id = ? AND id = ? FOR UPDATE',
          [m.businessId, id],
        );
        if (!rows[0]) throw notFound();
        // Changing what shoppers already see is publishing.
        if (rows[0].status === 'published' && !hasCapability(m.role, 'storefront.publish'))
          throw new AppError(403, 'FORBIDDEN', 'Only the owner can change a published page.');
        await update(conn, 'store_content', m.businessId, id, {
          kind: input.kind,
          // Without a new address the saved one stays.
          slug: input.slug || input.kind === 'about' ? slug : rows[0].slug,
          title: input.title,
          body: input.body,
          position: input.position,
        });
      } else {
        const [result] = await conn.execute(
          `INSERT INTO store_content (business_id, kind, slug, title, body, position)
           VALUES (?, ?, ?, ?, ?, ?) RETURNING id`,
          [m.businessId, input.kind, slug, input.title, input.body, input.position],
        );
        entryId = String(result.insertId);
      }
      await audit(conn, m.businessId, actor, 'content.saved', 'store_content', entryId, {
        kind: input.kind,
      });
    });
  } catch (error) {
    if (error?.code === 'ER_DUP_ENTRY')
      throw new AppError(
        409,
        'ALREADY_EXISTS',
        input.kind === 'about'
          ? 'This store already has an About page.'
          : 'Another entry already uses this web address.',
      );
    throw error;
  }
  return listContent(db, m);
}

export async function setContentStatus(db, m, actor, id, status) {
  await withTransaction(db, async (conn) => {
    const [result] = await conn.execute(
      `UPDATE store_content
          SET status = ?, published_at = CASE WHEN ? = 'published' THEN COALESCE(published_at, clock_timestamp()) END
        WHERE business_id = ? AND id = ?`,
      [status, status, m.businessId, id],
    );
    if (!result.affectedRows) throw notFound();
    await audit(conn, m.businessId, actor, 'content.status_changed', 'store_content', id, {
      status,
    });
  });
  return listContent(db, m);
}

export async function deleteContent(db, m, actor, id) {
  await withTransaction(db, async (conn) => {
    const [rows] = await conn.execute(
      'SELECT status FROM store_content WHERE business_id = ? AND id = ? FOR UPDATE',
      [m.businessId, id],
    );
    if (!rows[0]) throw notFound();
    if (rows[0].status === 'published' && !hasCapability(m.role, 'storefront.publish'))
      throw new AppError(403, 'FORBIDDEN', 'Only the owner can remove a published page.');
    await conn.execute('DELETE FROM store_content WHERE business_id = ? AND id = ?', [
      m.businessId,
      id,
    ]);
    await audit(conn, m.businessId, actor, 'content.deleted', 'store_content', id);
  });
  return listContent(db, m);
}

const excerpt = (body) => (body.length > 180 ? `${body.slice(0, 177).trimEnd()}…` : body);

export async function getPublicContent(db, slug) {
  const store = await requireStore(db, slug);
  const [rows] = await db.execute(
    `SELECT kind, slug, title, body, published_at FROM store_content
      WHERE business_id = ? AND status = 'published'
      ORDER BY kind, position, published_at DESC, id DESC LIMIT 100`,
    [store.businessId],
  );
  const about = rows.find((r) => r.kind === 'about');
  return {
    about: about ? { title: about.title, body: about.body } : null,
    faq: rows.filter((r) => r.kind === 'faq').map((r) => ({ question: r.title, answer: r.body })),
    journal: rows
      .filter((r) => r.kind === 'journal')
      .map((r) => ({
        slug: r.slug,
        title: r.title,
        excerpt: excerpt(r.body),
        publishedAt: iso(r.published_at),
      })),
  };
}

export async function getPublicPost(db, slug, entrySlug) {
  const store = await requireStore(db, slug);
  const [rows] = await db.execute(
    `SELECT title, body, published_at FROM store_content
      WHERE business_id = ? AND kind = 'journal' AND slug = ? AND status = 'published'`,
    [store.businessId, entrySlug],
  );
  if (!rows[0]) throw notFound();
  return {
    post: { title: rows[0].title, body: rows[0].body, publishedAt: iso(rows[0].published_at) },
  };
}

// ---------------------------------------------------------------------------------------------
// Contact form

export async function sendContactMessage(db, slug, input) {
  const store = await requireStore(db, slug);
  if (input.website) return { received: true };
  const [[{ total }]] = await db.execute(
    "SELECT COUNT(*) AS total FROM contact_messages WHERE business_id = ? AND status = 'new'",
    [store.businessId],
  );
  if (Number(total) >= MAX_PENDING) throw queueFull();
  await db.execute(
    'INSERT INTO contact_messages (business_id, name, email, message) VALUES (?, ?, ?, ?)',
    [store.businessId, input.name, input.email, input.message],
  );
  return { received: true };
}

export async function listMessages(db, m, { status }) {
  const [rows] = await db.execute(
    `SELECT id, name, email, message, status, created_at FROM contact_messages
      WHERE business_id = ? ${status ? 'AND status = ?' : ''}
      ORDER BY status = 'new' DESC, created_at DESC, id DESC LIMIT 100`,
    status ? [m.businessId, status] : [m.businessId],
  );
  return {
    messages: rows.map((r) => ({
      id: String(r.id),
      name: r.name,
      email: r.email,
      message: r.message,
      status: r.status,
      date: iso(r.created_at),
    })),
  };
}

export async function setMessageStatus(db, m, actor, id, status) {
  await withTransaction(db, async (conn) => {
    await update(conn, 'contact_messages', m.businessId, id, { status });
    await audit(conn, m.businessId, actor, 'contact_message.updated', 'contact_message', id, {
      status,
    });
  });
  return listMessages(db, m, {});
}

export async function deleteMessage(db, m, actor, id) {
  await withTransaction(db, async (conn) => {
    const [result] = await conn.execute(
      'DELETE FROM contact_messages WHERE business_id = ? AND id = ?',
      [m.businessId, id],
    );
    if (!result.affectedRows) throw notFound();
    await audit(conn, m.businessId, actor, 'contact_message.deleted', 'contact_message', id);
  });
  return listMessages(db, m, {});
}

// ---------------------------------------------------------------------------------------------
// Newsletter: double opt-in

/**
 * There is no verified live email provider, so delivery is never claimed: the local outbox and
 * test mailers are reported the same way.
 */
const deliveryState = (mailer) => (mailer.enabled ? 'unverified' : 'disabled');

/**
 * Same answer for a new, pending and subscribed address, so the form cannot be used to find out
 * who is on a list. An address already subscribed gets no further mail.
 */
export async function subscribe({ db, config, mailer, logger }, slug, input) {
  const store = await requireStore(db, slug);
  const answer = { received: true, delivery: deliveryState(mailer) };
  if (input.website) return answer;
  const confirm = randomToken();
  const unsubscribe = randomToken();
  const send = await withTransaction(db, async (conn) => {
    await conn.execute(
      `INSERT INTO newsletter_subscribers
         (business_id, email, confirm_token_hash, confirm_expires_at, unsubscribe_token_hash)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (business_id, lower(email)) DO NOTHING`,
      [
        store.businessId,
        input.email,
        digest(confirm),
        new Date(Date.now() + CONFIRM_TTL_MS),
        digest(unsubscribe),
      ],
    );
    const [[row]] = await conn.execute(
      `SELECT id, status, unsubscribe_token_hash FROM newsletter_subscribers
        WHERE business_id = ? AND lower(email) = lower(?) FOR UPDATE`,
      [store.businessId, input.email],
    );
    if (row.status === 'subscribed') return false;
    // A new row already holds these tokens; an existing one gets a fresh pair.
    if (row.unsubscribe_token_hash !== digest(unsubscribe))
      await conn.execute(
        `UPDATE newsletter_subscribers
            SET status = 'pending', confirm_token_hash = ?, confirm_expires_at = ?,
                unsubscribe_token_hash = ?, unsubscribed_at = NULL
          WHERE id = ?`,
        [digest(confirm), new Date(Date.now() + CONFIRM_TTL_MS), digest(unsubscribe), row.id],
      );
    return true;
  });
  if (send) {
    const link = (action, value) =>
      `${config.appOrigin}/store/${store.slug}/newsletter#${action}=${value}`;
    try {
      await mailer.send({
        to: input.email,
        subject: `Confirm your subscription to ${store.name}`,
        text: [
          `Confirm that you want news from ${store.name}:`,
          '',
          link('confirm', confirm),
          '',
          `The link works once and expires in ${CONFIRM_TTL_MS / HOUR} hours.`,
          'If you did not ask for this, ignore this email, or remove your address here:',
          link('unsubscribe', unsubscribe),
        ].join('\n'),
      });
    } catch (error) {
      logger?.error({ err: { code: error?.code ?? 'MAIL_FAILED' } }, 'newsletter email failed');
    }
  }
  return answer;
}

const invalidLink = () =>
  new AppError(400, 'INVALID_TOKEN', 'This link is invalid or has expired.');

export async function confirmSubscription(db, slug, token) {
  const store = await requireStore(db, slug);
  const [result] = await db.execute(
    `UPDATE newsletter_subscribers
        SET status = 'subscribed', subscribed_at = clock_timestamp(),
            confirm_token_hash = NULL, confirm_expires_at = NULL
      WHERE business_id = ? AND confirm_token_hash = ? AND confirm_expires_at > clock_timestamp()`,
    [store.businessId, digest(token)],
  );
  if (!result.affectedRows) throw invalidLink();
  return { status: 'subscribed' };
}

export async function unsubscribe(db, slug, token) {
  const store = await requireStore(db, slug);
  // No status guard: unsubscribing again with the same link succeeds (idempotent);
  // only an unknown token matches no row. Postgres counts the matched row even when
  // the values are already set, so affectedRows is the existence check here.
  const [result] = await db.execute(
    `UPDATE newsletter_subscribers
        SET status = 'unsubscribed', unsubscribed_at = COALESCE(unsubscribed_at, clock_timestamp()),
            confirm_token_hash = NULL, confirm_expires_at = NULL
      WHERE business_id = ? AND unsubscribe_token_hash = ?`,
    [store.businessId, digest(token)],
  );
  if (!result.affectedRows) throw invalidLink();
  return { status: 'unsubscribed' };
}

/** Counts only: addresses are not listed or exported. */
export async function newsletterSummary({ db, mailer }, m) {
  const [rows] = await db.execute(
    'SELECT status, COUNT(*) AS total FROM newsletter_subscribers WHERE business_id = ? GROUP BY status',
    [m.businessId],
  );
  const count = (status) => Number(rows.find((r) => r.status === status)?.total ?? 0);
  return {
    subscribed: count('subscribed'),
    pending: count('pending'),
    unsubscribed: count('unsubscribed'),
    delivery: deliveryState(mailer),
  };
}
