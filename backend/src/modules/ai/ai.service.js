import { withTransaction } from '../../db/pool.js';
import { AppError } from '../../shared/errors.js';
import { insertAuditLog } from '../audit/audit.repository.js';
import { buildContext, buildInventoryContext } from './ai.context.js';
import {
  assistantMessage,
  assistantPolicy,
  attachProductLinks,
  knowledgeUrls,
  parseSuggestion,
  systemPolicy,
  userMessage,
} from './ai.prompt.js';
import { AiProviderError, createAiProvider } from './ai.provider.js';
import * as repo from './ai.repository.js';

export const MAX_KNOWLEDGE_ENTRIES = 100;
const DEFAULT_SETTINGS = Object.freeze({
  enabled: false,
  autopilot_enabled: false,
  tone: 'friendly',
  reply_language: 'match',
  disclosure_accepted_at: null,
});
const PROVIDER_NAMES = { groq: 'Groq' };

const notFound = () => new AppError(404, 'NOT_FOUND', 'Not found.');

function settingsShape(row) {
  const settings = row ?? DEFAULT_SETTINGS;
  return {
    enabled: Boolean(settings.enabled),
    autopilot: Boolean(settings.autopilot_enabled),
    tone: settings.tone,
    replyLanguage: settings.reply_language,
    disclosureAccepted: Boolean(settings.disclosure_accepted_at),
  };
}

function knowledgeShape(row) {
  return {
    id: String(row.id),
    kind: row.kind,
    title: row.title,
    body: row.body,
    active: Boolean(row.active),
    channelId: row.channel_id === null ? null : String(row.channel_id),
    updatedAt: row.updated_at?.toISOString() ?? null,
  };
}

function startOfUtcDay() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export async function getSettings(db, config, membership) {
  const row = await repo.findSettings(db, membership.businessId);
  return {
    settings: settingsShape(row),
    provider: {
      available: config.ai.configured,
      name: config.ai.configured ? PROVIDER_NAMES[config.ai.provider] : null,
      model: config.ai.configured ? config.ai.model : null,
    },
  };
}

export async function updateSettings(db, config, membership, actor, input) {
  await withTransaction(db, async (conn) => {
    const row = await repo.findSettings(conn, membership.businessId, { forUpdate: true });
    const current = settingsShape(row);
    const next = {
      enabled: input.enabled ?? current.enabled,
      autopilot: input.autopilot ?? current.autopilot,
      tone: input.tone ?? current.tone,
      replyLanguage: input.replyLanguage ?? current.replyLanguage,
    };
    // Turning suggestions off always turns the auto-pilot off too.
    if (!next.enabled) {
      if (input.autopilot === true) {
        throw new AppError(
          409,
          'AI_AUTOPILOT_REQUIRES_SUGGESTIONS',
          'Turn on reply suggestions before turning on the auto-pilot.',
        );
      }
      next.autopilot = false;
    }
    const accepting = input.acceptDisclosure === true && !current.disclosureAccepted;
    if (next.enabled && !current.disclosureAccepted && !accepting) {
      throw new AppError(
        409,
        'AI_DISCLOSURE_REQUIRED',
        'Accept the AI data-sharing notice before turning on reply suggestions.',
      );
    }
    await repo.saveSettings(conn, membership.businessId, actor.userId, {
      ...next,
      // Postgres checks CHECK constraints on the proposed insert row before ON CONFLICT
      // DO UPDATE, so the stored acceptance time must be sent again, not left NULL.
      disclosureAcceptedAt: accepting ? new Date() : (row?.disclosure_accepted_at ?? null),
      disclosureAcceptedBy: accepting ? actor.userId : null,
    });
    await insertAuditLog(conn, {
      action: 'ai.settings_updated',
      resourceType: 'ai_settings',
      resourceId: membership.businessId,
      businessId: membership.businessId,
      actorUserId: actor.userId,
      requestId: actor.requestId,
      metadata: {
        enabled: next.enabled,
        autopilot: next.autopilot,
        tone: next.tone,
        replyLanguage: next.replyLanguage,
        disclosureAccepted: accepting || current.disclosureAccepted,
      },
    });
  });
  return getSettings(db, config, membership);
}

export async function listKnowledge(db, membership) {
  const rows = await repo.listKnowledge(db, membership.businessId);
  return { entries: rows.map(knowledgeShape), limit: MAX_KNOWLEDGE_ENTRIES };
}

async function auditKnowledge(db, membership, actor, action, id, kind) {
  await insertAuditLog(db, {
    action,
    resourceType: 'ai_knowledge',
    resourceId: id,
    businessId: membership.businessId,
    actorUserId: actor.userId,
    requestId: actor.requestId,
    metadata: kind ? { kind } : undefined,
  });
}

/** An entry can only be tied to one of this business's own Pages. */
async function assertOwnPage(db, membership, channelId) {
  if (channelId && !(await repo.channelExists(db, membership.businessId, channelId))) {
    throw new AppError(422, 'PAGE_NOT_FOUND', 'Choose a Page connected to this business.');
  }
}

export async function createKnowledge(db, membership, actor, input) {
  await assertOwnPage(db, membership, input.channelId);
  const id = await withTransaction(db, async (conn) => {
    if ((await repo.countKnowledge(conn, membership.businessId)) >= MAX_KNOWLEDGE_ENTRIES) {
      throw new AppError(
        409,
        'AI_KNOWLEDGE_LIMIT',
        `A business can keep at most ${MAX_KNOWLEDGE_ENTRIES} knowledge entries.`,
      );
    }
    const insertedId = await repo.insertKnowledge(conn, membership.businessId, actor.userId, {
      ...input,
      active: input.active ?? true,
    });
    await auditKnowledge(conn, membership, actor, 'ai.knowledge_created', insertedId, input.kind);
    return insertedId;
  });
  return { entry: knowledgeShape(await repo.findKnowledge(db, membership.businessId, id)) };
}

export async function updateKnowledge(db, membership, actor, id, input) {
  const current = await repo.findKnowledge(db, membership.businessId, id);
  if (!current) throw notFound();
  const next = {
    kind: input.kind ?? current.kind,
    title: input.title ?? current.title,
    body: input.body ?? current.body,
    active: input.active ?? Boolean(current.active),
    channelId: input.channelId === undefined ? current.channel_id : input.channelId,
  };
  await assertOwnPage(db, membership, input.channelId);
  if (!(await repo.updateKnowledge(db, membership.businessId, id, next))) throw notFound();
  await auditKnowledge(db, membership, actor, 'ai.knowledge_updated', id, next.kind);
  return { entry: knowledgeShape(await repo.findKnowledge(db, membership.businessId, id)) };
}

export async function deleteKnowledge(db, membership, actor, id) {
  if (!(await repo.deleteKnowledge(db, membership.businessId, id))) throw notFound();
  await auditKnowledge(db, membership, actor, 'ai.knowledge_deleted', id);
}

class QuotaExceeded extends Error {}

/**
 * Reserves one provider call from the business's daily AI budget (shared by every AI feature).
 * With storefront: true it must also fit the public chat's own share, in one transaction, so a
 * refused storefront call leaves the shared counter untouched.
 * @returns {Promise<boolean>} false when a limit is reached
 */
export async function reserveAiQuota(db, config, businessId, { storefront = false } = {}) {
  const since = startOfUtcDay();
  const day = since.toISOString().slice(0, 10);
  const all = { businessId, day, since, scope: 'all', limit: config.ai.dailyBusinessLimit };
  if (!storefront) return repo.reserveQuota(db, all);
  try {
    await withTransaction(db, async (conn) => {
      const share = { ...all, scope: 'storefront', limit: config.ai.storefrontDailyLimit };
      if (!(await repo.reserveQuota(conn, share))) throw new QuotaExceeded();
      if (!(await repo.reserveQuota(conn, all))) throw new QuotaExceeded();
    });
    return true;
  } catch (error) {
    if (error instanceof QuotaExceeded) return false;
    throw error;
  }
}

export const PROVIDER_FAILURES = {
  AI_RATE_LIMITED: {
    status: 429,
    outcome: 'rate_limited',
    message: 'The AI provider is busy or the quota is used up. Reply yourself or try again later.',
  },
  AI_TIMEOUT: {
    status: 504,
    outcome: 'timeout',
    message: 'The AI provider took too long. Reply yourself or try again.',
  },
  AI_MODEL_UNAVAILABLE: {
    status: 503,
    outcome: 'model_unavailable',
    message: 'The configured AI model is not available. Reply yourself.',
  },
  AI_INVALID_RESPONSE: {
    status: 502,
    outcome: 'invalid_response',
    message: 'The AI returned an unusable draft. Reply yourself or try again.',
  },
  AI_PROVIDER_ERROR: {
    status: 502,
    outcome: 'provider_error',
    message: 'The AI provider could not be reached. Reply yourself or try again.',
  },
};

/**
 * Generates one draft. Never sends, writes orders or calls tools: the only side effects are a
 * provider request and a content-free usage row.
 */
async function generate(db, config, membership, actor, kind, source, provider) {
  if (!config.ai.configured) {
    throw new AppError(503, 'AI_NOT_CONFIGURED', 'AI reply suggestions are not configured.');
  }
  const settings = settingsShape(await repo.findSettings(db, membership.businessId));
  if (!settings.disclosureAccepted) {
    throw new AppError(
      409,
      'AI_DISCLOSURE_REQUIRED',
      'The owner must accept the AI data-sharing notice first.',
    );
  }
  // Reply suggestions and the auto-pilot follow the switch; owner previews and the owner's
  // inventory assistant need only the accepted data-sharing notice.
  if ((kind === 'suggestion' || kind === 'autopilot') && !settings.enabled) {
    throw new AppError(
      409,
      'AI_DISABLED',
      'AI reply suggestions are turned off for this business.',
    );
  }
  const assistant = kind === 'assistant';
  const built = assistant
    ? await buildInventoryContext(db, membership.businessId, source.question)
    : await buildContext(db, membership.businessId, source);
  if (!built) throw notFound();
  // Reserved atomically just before the provider call (known risk 2, fixed in Commerce E04).
  if (!(await reserveAiQuota(db, config, membership.businessId))) {
    throw new AppError(
      429,
      'AI_DAILY_LIMIT',
      'This business has used today’s AI suggestions. Reply yourself; the limit resets at 00:00 UTC.',
    );
  }

  const client = provider ?? createAiProvider(config.ai);
  const started = Date.now();
  const usage = { businessId: membership.businessId, userId: actor.userId, kind };
  let completion;
  let suggestion;
  try {
    completion = await client.complete({
      system: assistant ? assistantPolicy() : systemPolicy(settings),
      user: assistant ? assistantMessage(built.context) : userMessage(built.context),
    });
    suggestion = parseSuggestion(
      completion.content,
      built.refs,
      [config.ai.apiKey, config.messenger.appSecret],
      assistant ? { withheldReply: 'The answer was withheld. Please ask again.' } : undefined,
    );
    if (assistant) {
      delete suggestion.linkRefs;
    } else {
      suggestion = attachProductLinks(suggestion, built.links, {
        origin: config.appOrigin,
        allowedUrls: knowledgeUrls(built.context),
      });
    }
  } catch (error) {
    const code =
      error instanceof AiProviderError || error?.code === 'AI_INVALID_RESPONSE'
        ? error.code
        : 'AI_PROVIDER_ERROR';
    const failure = PROVIDER_FAILURES[code] ?? PROVIDER_FAILURES.AI_PROVIDER_ERROR;
    await repo.recordUsage(db, {
      ...usage,
      outcome: failure.outcome,
      promptTokens: completion?.promptTokens,
      completionTokens: completion?.completionTokens,
      latencyMs: Date.now() - started,
    });
    const details =
      error instanceof AiProviderError && error.retryAfterSeconds
        ? { retryAfterSeconds: error.retryAfterSeconds }
        : undefined;
    throw new AppError(failure.status, code, failure.message, details);
  }
  await repo.recordUsage(db, {
    ...usage,
    outcome: suggestion.needsHuman ? 'needs_human' : 'ok',
    promptTokens: completion.promptTokens,
    completionTokens: completion.completionTokens,
    latencyMs: Date.now() - started,
  });
  return {
    suggestion: { ...suggestion, generatedAt: new Date().toISOString() },
  };
}

export function suggestReply(db, config, membership, actor, conversationId, provider) {
  return generate(db, config, membership, actor, 'suggestion', { conversationId }, provider);
}

/** Used by the auto-pilot worker: same pipeline, no user; counts toward the same limits. */
export function autopilotDraft(db, config, businessId, conversationId, provider) {
  return generate(
    db,
    config,
    { businessId },
    { userId: null, requestId: null },
    'autopilot',
    { conversationId },
    provider,
  );
}

/** The owner's read-only inventory assistant. Same limits, validation and usage accounting. */
export async function askAssistant(db, config, membership, actor, question, provider) {
  const { suggestion } = await generate(
    db,
    config,
    membership,
    actor,
    'assistant',
    { question },
    provider,
  );
  return { answer: suggestion };
}

export function testReply(db, config, membership, actor, message, provider) {
  return generate(db, config, membership, actor, 'test', { testMessage: message }, provider);
}

export async function usageToday(db, config, membership) {
  const rows = await repo.usageSummary(db, membership.businessId, startOfUtcDay());
  const byOutcome = Object.fromEntries(rows.map((row) => [row.outcome, Number(row.count)]));
  const used = Object.values(byOutcome).reduce((sum, count) => sum + count, 0);
  const autopilotSent = await repo.autopilotSentSince(db, membership.businessId, startOfUtcDay());
  return {
    usage: {
      used,
      limit: config.ai.dailyBusinessLimit,
      byOutcome,
      autopilotSent,
      autopilotLimit: config.ai.autopilotDailyLimit,
    },
  };
}
