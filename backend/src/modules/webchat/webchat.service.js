import { withTransaction } from '../../db/pool.js';
import { AppError } from '../../shared/errors.js';
import { hashToken, randomToken } from '../../shared/security/tokens.js';
import { insertAuditLog } from '../audit/audit.repository.js';
import { recordUsage } from '../ai/ai.repository.js';
import { createAiProvider, AiProviderError } from '../ai/ai.provider.js';
import { PROVIDER_FAILURES, reserveAiQuota } from '../ai/ai.service.js';
import { lockAccount } from '../storeAccounts/accounts.repository.js';
import { customerUnauthenticated } from '../storeAccounts/customerSession.js';
import { listAccountOrders } from '../storefront/checkout.repository.js';
import { parseJson, publicImage } from '../storefront/publicShapes.js';
import { listAssistantProducts } from '../storefront/storefront.repository.js';
import {
  buildStoreContext,
  hasBangla,
  orderQuestion,
  parseStoreReply,
  storefrontMessage,
  storefrontPolicy,
} from './webchat.ai.js';
import * as repo from './webchat.repository.js';

export const HISTORY_LIMIT = 60;
const SYNC_LIMIT = 100;
const AI_REPLIES_PER_SESSION_HOUR = 20;
const PUBLIC_AI_TIMEOUT_MS = 15_000;
const STAFF_LIST_LIMIT = 100;
const ORDERS_SHOWN = 3;

const chatUnavailable = () =>
  new AppError(404, 'CHAT_NOT_AVAILABLE', 'Chat is not available for this store.');
const chatNotFound = () =>
  new AppError(404, 'CHAT_NOT_FOUND', 'This chat has ended. Start a new one.');
const notFound = () => new AppError(404, 'NOT_FOUND', 'The requested resource was not found.');

const tokenHash = (token) => hashToken(token).toString('hex');
const preview = (text) => (text.length > 157 ? `${text.slice(0, 157)}…` : text);

/** Fixed texts shown to the shopper, in Bangla when the shopper writes in Bangla. */
const TEXT = {
  unavailable: {
    en: 'The assistant can’t answer right now. You can ask again or talk to a person.',
    bn: 'সহকারী এই মুহূর্তে উত্তর দিতে পারছে না। আবার জিজ্ঞেস করুন বা একজন মানুষের সাথে কথা বলুন।',
  },
  busy: {
    en: 'The assistant has answered a lot of questions today. Talk to a person and the store team will reply here.',
    bn: 'আজ সহকারী অনেক প্রশ্নের উত্তর দিয়েছে। একজন মানুষের সাথে কথা বলুন, স্টোর টিম এখানে উত্তর দেবে।',
  },
  waiting: {
    en: 'Thanks. A member of the store team will reply here as soon as they can.',
    bn: 'ধন্যবাদ। স্টোর টিমের একজন যত দ্রুত সম্ভব এখানে উত্তর দেবেন।',
  },
  orderSignIn: {
    en: 'I can only show orders to the person who placed them. Sign in to see yours here, or use Check an order with the tracking link from your confirmation.',
    bn: 'অর্ডারের তথ্য শুধু যিনি অর্ডার করেছেন তাঁকেই দেখানো যায়। এখানে দেখতে সাইন ইন করুন, অথবা কনফার্মেশনের ট্র্যাকিং লিংক দিয়ে “Check an order” ব্যবহার করুন।',
  },
  orderShown: {
    en: 'Here is what your account shows. I can’t change or cancel an order, but the store team can help.',
    bn: 'আপনার অ্যাকাউন্টের অর্ডার নিচে দেখুন। আমি অর্ডার পরিবর্তন বা বাতিল করতে পারি না, তবে স্টোর টিম সাহায্য করতে পারবে।',
  },
  orderMissing: {
    en: 'I couldn’t find that in your account. If you ordered as a guest, use the tracking link from your confirmation.',
    bn: 'আপনার অ্যাকাউন্টে এটি পাওয়া যায়নি। অতিথি হিসেবে অর্ডার করলে কনফার্মেশনের ট্র্যাকিং লিংক ব্যবহার করুন।',
  },
  joined: { en: 'A member of the store team joined the chat.' },
  handedBack: { en: 'You’re chatting with the store assistant again.' },
  closed: { en: 'The store team closed this chat. Send a message to reopen it.' },
};
// Bengali letters decide the language; ৳ (taka) and Bengali digits alone do not.
const say = (key, sample) => (hasBangla(sample ?? '') && TEXT[key].bn) || TEXT[key].en;

async function requireChatStore(db, slug) {
  const store = await repo.findChatStore(db, slug);
  if (!store || !store.ai_chat_enabled) throw chatUnavailable();
  return store;
}

const aiReady = (config, store) => Boolean(config.ai.configured && store.disclosure_accepted_at);

/**
 * The chat this visitor may open, or null. A guest chat needs its token. An account's chat needs
 * a live session of that account on this very request, so signing out closes it everywhere.
 */
async function openChat(db, config, store, { token, account }, customer) {
  const days = config.commerce.chatRetentionDays;
  if (account) {
    if (!customer) throw customerUnauthenticated();
    return repo.findSessionByAccount(db, store.business_id, customer.accountId, days);
  }
  return token ? repo.findSessionByToken(db, store.business_id, tokenHash(token), days) : null;
}

async function requireChat(db, config, store, ref, customer) {
  const session = await openChat(db, config, store, ref, customer);
  if (!session) throw chatNotFound();
  return session;
}

/** Public pages behind an answer, if they still exist: policies and published FAQ entries. */
async function sourceShapes(db, store, ids) {
  const faqIds = [...ids].filter((id) => id.startsWith('storefaq:')).map((id) => id.slice(9));
  const live = new Map();
  if (store.shipping_policy)
    live.set('policy:shipping', { label: 'Shipping policy', page: 'pages/shipping' });
  if (store.returns_policy)
    live.set('policy:returns', { label: 'Returns policy', page: 'pages/returns' });
  for (const row of await repo.faqTitles(db, store.business_id, faqIds))
    live.set(`storefaq:${row.id}`, { label: row.title, page: 'faq' });
  return live;
}

function cardShape(row, currency) {
  return {
    slug: row.slug,
    name: row.name,
    category: row.category,
    options: parseJson(row.variant_options),
    price: row.price,
    currency,
    inStock: Boolean(Number(row.in_stock)),
    image: publicImage(row),
  };
}

/**
 * Message DTOs with live product cards: names, prices and availability are read now, and
 * products no longer published drop out. Messages keep order numbers only; their status is read
 * for the account signed in on this request, so anyone else (or the same person after signing
 * out) sees none. Staff identity is never shown to shoppers.
 */
async function messageShapes(db, store, rows, { staffView = false, customer = null } = {}) {
  const slugs = new Set();
  const pages = new Set();
  const numbers = new Set();
  for (const row of rows) {
    const cards = parseJson(row.cards);
    for (const slug of cards?.products ?? []) slugs.add(slug);
    for (const page of cards?.pages ?? []) pages.add(page);
    for (const number of cards?.orders ?? []) numbers.add(number);
  }
  const [products, sources, orders] = await Promise.all([
    slugs.size
      ? listAssistantProducts(db, store.business_id, { limit: slugs.size, slugs: [...slugs] })
      : [],
    sourceShapes(db, store, pages),
    customer && !staffView
      ? repo.ownOrders(db, store.business_id, customer.accountId, [...numbers])
      : [],
  ]);
  const live = new Map(products.map((row) => [row.slug, cardShape(row, store.currency)]));
  const ownOrders = new Map(
    orders.map((row) => [
      row.order_number,
      {
        orderNumber: row.order_number,
        status: row.status,
        placedAt: row.created_at.toISOString(),
      },
    ]),
  );
  return rows.map((row) => {
    const cards = parseJson(row.cards) ?? {};
    const products = (cards.products ?? []).map((slug) => live.get(slug)).filter(Boolean);
    const proposal = cards.cartProposal;
    const proposed = proposal ? live.get(proposal.slug) : null;
    return {
      id: String(row.id),
      author: row.author,
      text: row.body,
      createdAt: row.created_at.toISOString(),
      products,
      cartProposal:
        proposed && proposed.inStock ? { slug: proposal.slug, quantity: proposal.quantity } : null,
      sources: (cards.pages ?? []).map((page) => sources.get(page)).filter(Boolean),
      orders: (cards.orders ?? []).map((number) => ownOrders.get(number)).filter(Boolean),
      orderHelp: Boolean(cards.orderHelp),
      suggestHandoff: Boolean(cards.suggestHandoff),
      ...(staffView && cards.orders ? { orderNumbers: cards.orders } : {}),
      ...(staffView && row.author === 'staff' ? { staffName: row.staff_name } : {}),
      ...(staffView && cards.flag ? { flag: cards.flag } : {}),
    };
  });
}

function sessionShape(row, config, store) {
  return {
    status: row.status,
    assistant: row.status === 'ai' && aiReady(config, store),
    remaining: Math.max(0, config.commerce.chatMessagesPerSession - Number(row.customer_messages)),
    saved: row.customer_account_id !== null,
  };
}

function emit(realtime, businessId, chatId) {
  realtime?.io?.to(`inbox:${businessId}`).emit('webchat:updated', { businessId, chatId });
}

// ---------------------------------------------------------------------------------------------
// Public (shopper). A guest chat opens with its token, an account's chat with the store session
// checked on this request (see openChat); the store comes from its slug.

export async function startChat(db, config, slug, ref, { customer } = {}) {
  const store = await requireChatStore(db, slug);
  const session = await openChat(db, config, store, ref, customer);
  if (!session) {
    return {
      chat: null,
      assistant: aiReady(config, store),
      messages: [],
    };
  }
  const rows = await repo.listMessages(db, store.business_id, session.id, { limit: HISTORY_LIMIT });
  return {
    chat: sessionShape(session, config, store),
    assistant: aiReady(config, store),
    messages: await messageShapes(db, store, rows, { customer }),
  };
}

/**
 * Saves a guest chat to the signed-in account, because the shopper asked for it. The token stops
 * working at once; from then on the chat needs that account's session.
 */
export async function attachChat(db, config, slug, { token }, { realtime, customer } = {}) {
  if (!customer) throw customerUnauthenticated();
  const store = await requireChatStore(db, slug);
  const session = await requireChat(db, config, store, { token }, customer);
  const attached = await repo.attachSession(
    db,
    store.business_id,
    session.id,
    customer.accountId,
    tokenHash(randomToken()),
  );
  if (!attached) throw chatNotFound();
  emit(realtime, store.business_id, session.id);
  return startChat(db, config, slug, { account: true }, { customer });
}

export async function syncChat(db, config, slug, { after, ...ref }, { customer } = {}) {
  const store = await requireChatStore(db, slug);
  const session = await requireChat(db, config, store, ref, customer);
  const rows = await repo.listMessages(db, store.business_id, session.id, {
    after,
    limit: after ? SYNC_LIMIT : HISTORY_LIMIT,
  });
  return {
    chat: sessionShape(session, config, store),
    messages: await messageShapes(db, store, rows, { customer }),
  };
}

/**
 * Answers a question about a placed order without the AI provider: the shopper's own orders when
 * signed in, otherwise how to see them. Someone else's order number and one that does not exist
 * get the same answer.
 */
async function orderReply(db, store, text, customer) {
  const question = orderQuestion(text);
  if (!question) return null;
  const reply = (key, cards) => ({ author: 'ai', body: say(key, text), cards });
  if (!customer) return reply('orderSignIn', { orderHelp: true });
  const rows = question.numbers.length
    ? await repo.ownOrders(db, store.business_id, customer.accountId, question.numbers)
    : (
        await listAccountOrders(db, store.business_id, customer.accountId, {
          page: 1,
          pageSize: ORDERS_SHOWN,
        })
      ).rows;
  return rows.length
    ? reply('orderShown', { orders: rows.map((r) => r.order_number), suggestHandoff: true })
    : reply('orderMissing', { orderHelp: true, suggestHandoff: true });
}

async function assistantReply(db, config, store, session, customer, input, provider) {
  const sample = customer.body;
  const fallback = (key, extra = {}) => ({
    author: 'system',
    body: say(key, sample),
    cards: { suggestHandoff: true, ...extra },
  });
  if (!aiReady(config, store)) return fallback('unavailable', { flag: 'ai_unavailable' });

  const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
  if (
    (await repo.countAiRepliesSince(db, store.business_id, session.id, hourAgo)) >=
    AI_REPLIES_PER_SESSION_HOUR
  ) {
    return fallback('busy', { flag: 'session_limit' });
  }

  const history = await repo.listMessages(db, store.business_id, session.id, { limit: 10 });
  const built = await buildStoreContext(db, store, {
    history: history.map((row) => ({ author: row.author, body: row.body })),
    page: input.page,
    cart: input.cart ?? [],
  });
  if (!(await reserveAiQuota(db, config, store.business_id, { storefront: true }))) {
    return fallback('busy', { flag: 'daily_limit' });
  }

  const client =
    provider ??
    createAiProvider({
      ...config.ai,
      timeoutMs: Math.min(config.ai.timeoutMs, PUBLIC_AI_TIMEOUT_MS),
    });
  const started = Date.now();
  const usage = { businessId: store.business_id, userId: null, kind: 'storefront' };
  let completion;
  try {
    completion = await client.complete({
      system: storefrontPolicy(),
      user: storefrontMessage(built.context),
    });
    const answer = parseStoreReply(completion.content, built, [
      config.ai.apiKey,
      config.messenger.appSecret,
    ]);
    await recordUsage(db, {
      ...usage,
      outcome: answer.needsHuman ? 'needs_human' : 'ok',
      promptTokens: completion.promptTokens,
      completionTokens: completion.completionTokens,
      latencyMs: Date.now() - started,
    });
    return {
      author: 'ai',
      body: answer.reply,
      cards: {
        products: answer.products,
        ...(answer.pages.length ? { pages: answer.pages } : {}),
        ...(answer.cartProposal ? { cartProposal: answer.cartProposal } : {}),
        ...(answer.needsHuman ? { suggestHandoff: true } : {}),
      },
    };
  } catch (error) {
    const code =
      error instanceof AiProviderError || error?.code === 'AI_INVALID_RESPONSE'
        ? error.code
        : 'AI_PROVIDER_ERROR';
    const failure = PROVIDER_FAILURES[code] ?? PROVIDER_FAILURES.AI_PROVIDER_ERROR;
    await recordUsage(db, {
      ...usage,
      outcome: failure.outcome,
      promptTokens: completion?.promptTokens,
      completionTokens: completion?.completionTokens,
      latencyMs: Date.now() - started,
    });
    return fallback('unavailable', { flag: failure.outcome });
  }
}

async function replay(db, config, store, session, customer, shopper) {
  const reply = await repo.findReplyTo(db, store.business_id, session.id, customer.id);
  const rows = reply ? [customer, reply] : [customer];
  const fresh = await repo.findSession(db, store.business_id, session.id);
  return {
    status: 200,
    body: {
      chat: sessionShape(fresh, config, store),
      messages: await messageShapes(db, store, rows, { customer: shopper }),
      replayed: true,
    },
  };
}

/**
 * Saves the shopper's message, then answers it with the assistant while the chat is with the
 * assistant. A resent message (same clientMessageId) returns the saved message and its answer.
 * Provider failures, quota and missing setup become a fallback message offering a person; they
 * never fail the request, so the store keeps working without AI.
 */
export async function sendChatMessage(
  db,
  config,
  slug,
  input,
  { realtime, provider, customer: shopper = null } = {},
) {
  const store = await requireChatStore(db, slug);
  let token = null;
  let created = false;
  let session = await openChat(db, config, store, input, shopper);
  if (input.token && !session) throw chatNotFound();
  if (!session && input.account) {
    // The account row serializes two first messages, so they land in one chat.
    session = await withTransaction(db, async (conn) => {
      await lockAccount(conn, store.business_id, shopper.accountId);
      const current = await openChat(conn, config, store, input, shopper);
      if (current) return current;
      const id = await repo.insertSession(
        conn,
        store.business_id,
        tokenHash(randomToken()),
        shopper.accountId,
      );
      created = true;
      return repo.findSession(conn, store.business_id, id);
    });
  } else if (!session) {
    created = true;
    token = randomToken();
    const id = await repo.insertSession(db, store.business_id, tokenHash(token));
    session = await repo.findSession(db, store.business_id, id);
  }

  const existing = await repo.findMessageByClientId(
    db,
    store.business_id,
    session.id,
    input.clientMessageId,
  );
  if (existing) return replay(db, config, store, session, existing, shopper);
  if (Number(session.customer_messages) >= config.commerce.chatMessagesPerSession) {
    throw new AppError(
      429,
      'CHAT_LIMIT',
      'This chat has reached its message limit. Start a new chat or contact the store.',
    );
  }

  let customerId;
  try {
    customerId = await repo.insertMessage(db, store.business_id, session.id, {
      author: 'customer',
      body: input.text,
      clientMessageId: input.clientMessageId,
    });
  } catch (error) {
    if (error?.code !== 'ER_DUP_ENTRY') throw error;
    const raced = await repo.findMessageByClientId(
      db,
      store.business_id,
      session.id,
      input.clientMessageId,
    );
    return replay(db, config, store, session, raced, shopper);
  }
  await repo.touchForCustomer(db, store.business_id, session.id, preview(input.text));
  const customer = await repo.findMessage(db, store.business_id, session.id, customerId);
  emit(realtime, store.business_id, session.id);

  const rows = [customer];
  const current = await repo.findSession(db, store.business_id, session.id);
  if (current.status === 'ai') {
    const answer =
      (await orderReply(db, store, input.text, shopper)) ??
      (await assistantReply(db, config, store, current, customer, input, provider));
    try {
      const replyId = await repo.insertMessage(db, store.business_id, session.id, {
        ...answer,
        replyToId: customer.id,
      });
      await repo.touchForReply(db, store.business_id, session.id, preview(answer.body));
      rows.push(await repo.findMessage(db, store.business_id, session.id, replyId));
    } catch (error) {
      if (error?.code !== 'ER_DUP_ENTRY') throw error;
      const reply = await repo.findReplyTo(db, store.business_id, session.id, customer.id);
      if (reply) rows.push(reply);
    }
  } else if (current.status === 'waiting' && session.status !== 'waiting') {
    // A closed chat that this message reopened: tell the shopper a person will answer.
    const id = await repo.insertMessage(db, store.business_id, session.id, {
      author: 'system',
      body: say('waiting', input.text),
      replyToId: customer.id,
    });
    rows.push(await repo.findMessage(db, store.business_id, session.id, id));
  }

  const fresh = await repo.findSession(db, store.business_id, session.id);
  return {
    status: created ? 201 : 200,
    body: {
      ...(token ? { token } : {}),
      chat: sessionShape(fresh, config, store),
      messages: await messageShapes(db, store, rows, { customer: shopper }),
    },
  };
}

/** The shopper asks for a person: the assistant stops answering this chat. */
export async function requestHuman(db, config, slug, ref, { realtime, customer } = {}) {
  const store = await requireChatStore(db, slug);
  const session = await requireChat(db, config, store, ref, customer);
  const rows = [];
  if (session.status === 'ai' || session.status === 'closed') {
    await repo.setStatus(db, store.business_id, session.id, 'waiting');
    const recent = await repo.listMessages(db, store.business_id, session.id, { limit: 10 });
    const sample = recent.findLast((m) => m.author === 'customer')?.body;
    const id = await repo.insertMessage(db, store.business_id, session.id, {
      author: 'system',
      body: say('waiting', sample),
    });
    await repo.touchForReply(db, store.business_id, session.id, 'Asked for a person');
    rows.push(await repo.findMessage(db, store.business_id, session.id, id));
    emit(realtime, store.business_id, session.id);
  }
  const fresh = await repo.findSession(db, store.business_id, session.id);
  return {
    chat: sessionShape(fresh, config, store),
    messages: await messageShapes(db, store, rows, { customer }),
  };
}

/**
 * The shopper deletes the chat and every message in it. For an account that means every chat
 * saved to it, so an older one never reappears.
 */
export async function deleteChat(db, config, slug, ref, { realtime, customer } = {}) {
  const store = await requireChatStore(db, slug);
  const session = await openChat(db, config, store, ref, customer);
  if (!session) return;
  if (ref.account) await repo.deleteAccountSessions(db, store.business_id, customer.accountId);
  else await repo.deleteSession(db, store.business_id, session.id);
  emit(realtime, store.business_id, session.id);
}

// ---------------------------------------------------------------------------------------------
// Staff (tenant from membership). Website chats never use the Messenger send path.

function staffChatShape(row) {
  return {
    id: String(row.id),
    status: row.status,
    // Shown only once the chat is the account's: started signed in, or saved by the shopper.
    customerName: row.account_name ?? null,
    preview: row.last_preview,
    unread: Number(row.staff_unread),
    customerMessages: Number(row.customer_messages),
    lastMessageAt: row.last_message_at?.toISOString() ?? null,
    handoffAt: row.handoff_at?.toISOString() ?? null,
    createdAt: row.created_at.toISOString(),
  };
}

async function staffStore(db, businessId) {
  const [rows] = await db.execute(
    `SELECT s.business_id, s.slug, s.ai_chat_enabled, s.shipping_policy, s.returns_policy,
            b.currency, ai.disclosure_accepted_at
       FROM businesses b
       LEFT JOIN storefronts s ON s.business_id = b.id
       LEFT JOIN ai_settings ai ON ai.business_id = b.id
      WHERE b.id=?`,
    [businessId],
  );
  return { business_id: businessId, currency: rows[0]?.currency ?? 'BDT', ...rows[0] };
}

export async function listStaffChats(db, config, membership, filter) {
  const [rows, counts, store] = await Promise.all([
    repo.listSessions(db, membership.businessId, filter, STAFF_LIST_LIMIT),
    repo.countSessions(db, membership.businessId),
    staffStore(db, membership.businessId),
  ]);
  const byStatus = Object.fromEntries(counts.map((row) => [row.status, Number(row.count)]));
  return {
    chats: rows.map(staffChatShape),
    counts: {
      waiting: byStatus.waiting ?? 0,
      human: byStatus.human ?? 0,
      ai: byStatus.ai ?? 0,
      closed: byStatus.closed ?? 0,
      unread: counts.reduce((sum, row) => sum + Number(row.unread), 0),
    },
    chatEnabled: Boolean(store.ai_chat_enabled),
    retentionDays: config.commerce.chatRetentionDays,
    assistantAvailable: Boolean(store.ai_chat_enabled && aiReady(config, store)),
    storeSlug: store.slug ?? null,
  };
}

export async function getStaffChat(db, membership, chatId) {
  const session = await repo.findSession(db, membership.businessId, chatId);
  if (!session) throw notFound();
  await repo.markStaffRead(db, membership.businessId, chatId);
  const store = await staffStore(db, membership.businessId);
  const rows = await repo.listMessages(db, membership.businessId, chatId, { limit: 200 });
  return {
    chat: staffChatShape({ ...session, staff_unread: 0 }),
    messages: await messageShapes(db, store, rows, { staffView: true }),
  };
}

export async function staffReply(db, membership, actor, chatId, input, { realtime } = {}) {
  const session = await repo.findSession(db, membership.businessId, chatId);
  if (!session) throw notFound();
  let id;
  const existing = await repo.findMessageByClientId(
    db,
    membership.businessId,
    chatId,
    input.clientRequestId,
  );
  if (existing) {
    id = String(existing.id);
  } else {
    try {
      id = await repo.insertMessage(db, membership.businessId, chatId, {
        author: 'staff',
        body: input.text,
        clientMessageId: input.clientRequestId,
        staffUserId: actor.userId,
        staffName: actor.name,
      });
    } catch (error) {
      if (error?.code !== 'ER_DUP_ENTRY') throw error;
      id = String(
        (await repo.findMessageByClientId(db, membership.businessId, chatId, input.clientRequestId))
          .id,
      );
    }
    // Replying takes the chat over: the assistant stops answering it.
    if (session.status !== 'human') {
      await repo.setStatus(db, membership.businessId, chatId, 'human', {
        assignedUserId: actor.userId,
      });
      await insertAuditLog(db, {
        action: 'webchat.taken_over',
        resourceType: 'web_chat',
        resourceId: chatId,
        businessId: membership.businessId,
        actorUserId: actor.userId,
        requestId: actor.requestId,
        metadata: { from: session.status },
      });
    }
    await repo.touchForReply(db, membership.businessId, chatId, preview(input.text));
    await repo.markStaffRead(db, membership.businessId, chatId);
    emit(realtime, membership.businessId, chatId);
  }
  const store = await staffStore(db, membership.businessId);
  const [message] = await messageShapes(
    db,
    store,
    [await repo.findMessage(db, membership.businessId, chatId, id)],
    { staffView: true },
  );
  return { message };
}

const STATUS_NOTICE = { human: 'joined', ai: 'handedBack', closed: 'closed' };

export async function setStaffStatus(db, membership, actor, chatId, status, { realtime } = {}) {
  const session = await repo.findSession(db, membership.businessId, chatId);
  if (!session) throw notFound();
  if (session.status !== status) {
    await repo.setStatus(db, membership.businessId, chatId, status, {
      assignedUserId: actor.userId,
    });
    await repo.insertMessage(db, membership.businessId, chatId, {
      author: 'system',
      body: TEXT[STATUS_NOTICE[status]].en,
    });
    await insertAuditLog(db, {
      action: 'webchat.status_changed',
      resourceType: 'web_chat',
      resourceId: chatId,
      businessId: membership.businessId,
      actorUserId: actor.userId,
      requestId: actor.requestId,
      metadata: { from: session.status, to: status },
    });
    emit(realtime, membership.businessId, chatId);
  }
  return getStaffChat(db, membership, chatId);
}

export async function deleteStaffChat(db, membership, actor, chatId, { realtime } = {}) {
  if (!(await repo.deleteSession(db, membership.businessId, chatId))) throw notFound();
  await insertAuditLog(db, {
    action: 'webchat.deleted',
    resourceType: 'web_chat',
    resourceId: chatId,
    businessId: membership.businessId,
    actorUserId: actor.userId,
    requestId: actor.requestId,
  });
  emit(realtime, membership.businessId, chatId);
}

/** Deletes chats past the retention window. Returns how many were deleted. */
export async function purgeExpiredChats(db, config) {
  let total = 0;
  for (let round = 0; round < 20; round += 1) {
    const deleted = await repo.purgeInactive(db, config.commerce.chatRetentionDays);
    total += deleted;
    if (deleted < 500) break;
  }
  return total;
}
