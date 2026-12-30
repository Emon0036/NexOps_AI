import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { parseAppDatabaseConfig } from './database.js';

/** Default local mail catcher directory: backend/storage/mail-outbox (git-ignored). */
export const DEFAULT_MAIL_OUTBOX_DIR = fileURLToPath(
  new URL('../../storage/mail-outbox', import.meta.url),
);

/** Default local media directory: backend/storage/media (git-ignored). */
export const DEFAULT_MEDIA_DIR = fileURLToPath(new URL('../../storage/media', import.meta.url));

const secret = z
  .string()
  .min(43, 'must be at least 32 random bytes (43+ base64url characters)')
  .max(512)
  .refine((value) => !/change-?me|example|placeholder|your[-_]?secret/i.test(value), {
    message: 'looks like a placeholder; generate a random value',
  });

const base64EncryptionKey = z
  .string()
  .min(1)
  .max(128)
  .refine((value) => {
    const bytes = Buffer.from(value, 'base64');
    return bytes.length === 32 && bytes.toString('base64') === value;
  }, 'must be a canonical base64-encoded 32-byte key');

/** The single frontend route Meta may redirect to after login (see META_OAUTH_REDIRECT_URI). */
export const META_OAUTH_CALLBACK_PATH = '/oauth/meta/callback';

const optionalEnv = (schema) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional());

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    APP_ORIGIN: z.url({ protocol: /^https?$/ }),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    // Number of reverse-proxy hops to trust for client IP resolution. 0 = trust none.
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(10).default(0),
    // Header the platform's edge always overwrites with the visitor's address (Render sits behind
    // Cloudflare). Never set it on a host that is reachable without that edge.
    CLIENT_IP_HEADER: optionalEnv(z.enum(['cf-connecting-ip'])),

    // --- Authentication (Phase 03) ---
    // Independent random secrets of at least 32 bytes (43+ base64url characters).
    JWT_ACCESS_SECRET: secret,
    CSRF_SECRET: secret,
    JWT_ISSUER: z.string().min(1).max(100).default('nexops-api'),
    JWT_AUDIENCE: z.string().min(1).max(100).default('nexops-web'),
    ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().int().min(5).max(60).default(15),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),
    // 12 takes about 210 ms per hash on the development machine (benchmarked in Phase 03).
    BCRYPT_COST: z.coerce.number().int().min(4).max(15).default(12),
    // 'closed' refuses self-service sign-up. Production must stay closed until email
    // verification and password recovery exist (see docs/SECURITY.md).
    REGISTRATION_MODE: z.enum(['open', 'closed']).default('open'),

    // --- Facebook Messenger (Phase 06) ---
    META_APP_ID: optionalEnv(z.string().max(100)),
    META_APP_SECRET: optionalEnv(z.string().max(512)),
    META_WEBHOOK_VERIFY_TOKEN: optionalEnv(secret),
    META_GRAPH_API_VERSION: z
      .string()
      .regex(/^v\d+\.\d+$/)
      .default('v27.0'),
    META_TEST_PAGE_ID: optionalEnv(z.string().regex(/^\d{1,100}$/)),
    META_TEST_PAGE_ACCESS_TOKEN: optionalEnv(z.string().min(1).max(4096)),
    CHANNEL_TOKEN_ENCRYPTION_KEY: optionalEnv(base64EncryptionKey),
    COMMERCE_ENCRYPTION_KEY: optionalEnv(base64EncryptionKey),
    WOO_ALLOWED_ORIGINS: optionalEnv(z.string().max(4096)),
    TOKEN_ENCRYPTION_KEY: optionalEnv(base64EncryptionKey),

    // --- Meta OAuth (Phase 07B) ---
    // Must be exactly `${APP_ORIGIN}/oauth/meta/callback` and listed in the Meta app's Valid OAuth
    // Redirect URIs. Setting it enables owner self-service Page connection.
    META_OAUTH_REDIRECT_URI: optionalEnv(z.url({ protocol: /^https?$/ }).max(500)),
    // Optional Facebook Login for Business configuration ID; when set it replaces `scope`.
    META_LOGIN_CONFIG_ID: optionalEnv(z.string().regex(/^\d{1,40}$/)),

    // --- Cloud AI reply suggestions (Phase 08) ---
    // Only allowlisted providers with fixed HTTPS base URLs (see modules/ai/ai.provider.js).
    AI_PROVIDER: optionalEnv(z.enum(['groq'])),
    // A model ID verified with `npm run ai:models -w backend`. There is deliberately no default.
    AI_MODEL: optionalEnv(
      z
        .string()
        .regex(/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,99}$/)
        .refine((value) => !value.includes('://'), 'must be a model ID, not a URL'),
    ),
    GROQ_API_KEY: optionalEnv(z.string().min(20).max(512)),
    // Optional, for reasoning models that accept it (Groq: none|default|low|medium|high).
    AI_REASONING_EFFORT: optionalEnv(z.enum(['none', 'default', 'low', 'medium', 'high'])),
    AI_TIMEOUT_MS: z.coerce.number().int().min(2000).max(60000).default(20000),
    AI_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(100).max(2000).default(600),
    AI_DAILY_BUSINESS_LIMIT: z.coerce.number().int().min(1).max(10000).default(200),
    AI_USER_REQUESTS_PER_15_MIN: z.coerce.number().int().min(1).max(200).default(20),
    // Auto-pilot caps: automatic replies per business per UTC day, per conversation per hour.
    AI_AUTOPILOT_DAILY_LIMIT: z.coerce.number().int().min(1).max(5000).default(100),
    AI_AUTOPILOT_CONVERSATION_HOURLY_LIMIT: z.coerce.number().int().min(1).max(20).default(10),
    // Website customer chat (Commerce E04): AI answers per business per UTC day (a share of
    // AI_DAILY_BUSINESS_LIMIT, which still applies), customer messages per chat, and days a chat
    // is kept after its last activity.
    AI_STOREFRONT_DAILY_LIMIT: z.coerce.number().int().min(1).max(10000).default(100),
    WEB_CHAT_MESSAGES_PER_SESSION: z.coerce.number().int().min(5).max(500).default(40),
    WEB_CHAT_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(30),

    // Uploaded storefront images: 'local' = files in MEDIA_LOCAL_DIR; 'database' = media_blobs,
    // for hosts without a permanent disk (included in every database backup).
    MEDIA_STORAGE_DRIVER: z.enum(['local', 'database']).default('local'),
    MEDIA_LOCAL_DIR: optionalEnv(z.string().min(1).max(500)),
    MEDIA_MAX_UPLOAD_BYTES: z.coerce
      .number()
      .int()
      .min(100_000)
      .max(10 * 1024 * 1024)
      .default(5 * 1024 * 1024),

    // Optional single-host deployment: absolute path of the built frontend (frontend/dist). When
    // set, the API process also serves the app, with history fallback and server-rendered share
    // metadata for public store pages (see backend/src/web/webHost.js).
    WEB_DIST_DIR: optionalEnv(z.string().min(1).max(500)),

    // Guest checkout. Tracking links stop working after this many days; each visitor IP may
    // place this many store orders per 10 minutes.
    ORDER_TRACKING_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(60),
    CHECKOUT_ORDERS_PER_10_MIN: z.coerce.number().int().min(1).max(1000).default(20),

    // Customer accounts (Commerce 2.2 E01C). A store sign-in lasts at most CUSTOMER_SESSION_DAYS
    // and ends earlier after CUSTOMER_SESSION_IDLE_DAYS without use.
    CUSTOMER_SESSION_DAYS: z.coerce.number().int().min(1).max(90).default(30),
    CUSTOMER_SESSION_IDLE_DAYS: z.coerce.number().int().min(1).max(90).default(14),
    // Store account registrations each visitor IP may make per hour.
    CUSTOMER_REGISTRATIONS_PER_HOUR: z.coerce.number().int().min(1).max(1000).default(10),
    // Account email (verification, password reset). 'outbox' writes each message as a .eml file
    // to MAIL_OUTBOX_DIR for local development and is refused in production; 'disabled' sends
    // nothing. Live delivery needs an approved sender and a provider transport (not built yet).
    MAIL_TRANSPORT: optionalEnv(z.enum(['outbox', 'disabled'])),
    MAIL_OUTBOX_DIR: optionalEnv(z.string().min(1).max(500)),
    MAIL_FROM: optionalEnv(z.email().max(254)),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production' && !env.APP_ORIGIN.startsWith('https://')) {
      ctx.addIssue({
        code: 'custom',
        path: ['APP_ORIGIN'],
        message: 'must use https in production',
      });
    }
    if (env.NODE_ENV === 'production' && env.MAIL_TRANSPORT === 'outbox') {
      ctx.addIssue({
        code: 'custom',
        path: ['MAIL_TRANSPORT'],
        message: 'outbox is for local development only',
      });
    }
    if (env.JWT_ACCESS_SECRET && env.JWT_ACCESS_SECRET === env.CSRF_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['CSRF_SECRET'],
        message: 'must differ from JWT_ACCESS_SECRET',
      });
    }
    if (Boolean(env.META_TEST_PAGE_ID) !== Boolean(env.META_TEST_PAGE_ACCESS_TOKEN)) {
      ctx.addIssue({
        code: 'custom',
        path: ['META_TEST_PAGE_ID'],
        message: 'META_TEST_PAGE_ID and META_TEST_PAGE_ACCESS_TOKEN must be configured together',
      });
    }
    if (env.META_WEBHOOK_VERIFY_TOKEN && !env.META_APP_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['META_APP_SECRET'],
        message: 'is required when META_WEBHOOK_VERIFY_TOKEN is configured',
      });
    }
    if (
      env.META_TEST_PAGE_ACCESS_TOKEN &&
      !(env.CHANNEL_TOKEN_ENCRYPTION_KEY ?? env.TOKEN_ENCRYPTION_KEY)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['CHANNEL_TOKEN_ENCRYPTION_KEY'],
        message: 'is required when META_TEST_PAGE_ACCESS_TOKEN is configured',
      });
    }
    if (
      env.CHANNEL_TOKEN_ENCRYPTION_KEY &&
      env.TOKEN_ENCRYPTION_KEY &&
      env.CHANNEL_TOKEN_ENCRYPTION_KEY !== env.TOKEN_ENCRYPTION_KEY
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['CHANNEL_TOKEN_ENCRYPTION_KEY'],
        message: 'must match TOKEN_ENCRYPTION_KEY when both are set',
      });
    }
    if (env.META_OAUTH_REDIRECT_URI) {
      const expected = `${new URL(env.APP_ORIGIN).origin}${META_OAUTH_CALLBACK_PATH}`;
      if (env.META_OAUTH_REDIRECT_URI !== expected) {
        ctx.addIssue({
          code: 'custom',
          path: ['META_OAUTH_REDIRECT_URI'],
          message: `must be exactly APP_ORIGIN followed by ${META_OAUTH_CALLBACK_PATH}`,
        });
      }
      for (const name of ['META_APP_ID', 'META_APP_SECRET']) {
        if (!env[name]) {
          ctx.addIssue({
            code: 'custom',
            path: [name],
            message: 'is required when META_OAUTH_REDIRECT_URI is configured',
          });
        }
      }
      if (!(env.CHANNEL_TOKEN_ENCRYPTION_KEY ?? env.TOKEN_ENCRYPTION_KEY)) {
        ctx.addIssue({
          code: 'custom',
          path: ['CHANNEL_TOKEN_ENCRYPTION_KEY'],
          message: 'is required when META_OAUTH_REDIRECT_URI is configured',
        });
      }
    }
    if (env.META_LOGIN_CONFIG_ID && !env.META_OAUTH_REDIRECT_URI) {
      ctx.addIssue({
        code: 'custom',
        path: ['META_OAUTH_REDIRECT_URI'],
        message: 'is required when META_LOGIN_CONFIG_ID is configured',
      });
    }
    if (env.NODE_ENV !== 'test' && env.BCRYPT_COST < 12) {
      ctx.addIssue({
        code: 'custom',
        path: ['BCRYPT_COST'],
        message: 'must be at least 12 outside tests',
      });
    }
    if (env.AI_PROVIDER) {
      for (const name of ['AI_MODEL', 'GROQ_API_KEY']) {
        if (!env[name]) {
          ctx.addIssue({
            code: 'custom',
            path: [name],
            message: 'is required when AI_PROVIDER is set',
          });
        }
      }
    }
    if (
      env.NODE_ENV === 'production' &&
      env.MEDIA_STORAGE_DRIVER === 'local' &&
      !env.MEDIA_LOCAL_DIR
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['MEDIA_LOCAL_DIR'],
        message: 'must point at a durable, backed-up volume in production',
      });
    }
    if (env.NODE_ENV === 'production' && env.TRUST_PROXY_HOPS === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['TRUST_PROXY_HOPS'],
        message: 'must count the HTTPS proxies in front of the app in production',
      });
    }
    if (env.NODE_ENV === 'production' && env.REGISTRATION_MODE !== 'closed') {
      ctx.addIssue({
        code: 'custom',
        path: ['REGISTRATION_MODE'],
        message: "must be 'closed' in production until email verification and recovery exist",
      });
    }
  });

/**
 * @typedef {object} AppConfig
 * @property {'development'|'test'|'production'} env
 * @property {boolean} isProduction
 * @property {number} port
 * @property {string} appOrigin  Exact browser origin allowed by CORS (no trailing slash).
 * @property {string} logLevel
 * @property {number} trustProxyHops
 * @property {string} [clientIpHeader]
 * @property {Readonly<import('./database.js').DatabaseConfig>} database  App database
 *   (`DATABASE_URL`, Neon pooled; `database.direct` holds `DIRECT_DATABASE_URL` when set).
 * @property {Readonly<AuthConfig>} auth
 * @property {Readonly<MediaConfig>} media
 * @property {Readonly<CommerceConfig>} commerce
 * @property {Readonly<{ distDir?: string }>} web
 * @property {Readonly<{ sessionTtlSeconds: number, idleSeconds: number, registrationsPerHour: number }>} customers
 * @property {Readonly<MailConfig>} mail
 */

/** @typedef {{ transport: 'outbox' | 'disabled', outboxDir: string, from: string }} MailConfig */
/** @typedef {{ key?: string, origins: string[], trackingTtlDays: number, checkoutOrdersPer10Min: number }} CommerceConfig */

/** @typedef {{ driver: 'local' | 'database', localDir: string, maxUploadBytes: number }} MediaConfig */

/**
 * @typedef {object} AuthConfig
 * @property {string} jwtAccessSecret
 * @property {string} csrfSecret
 * @property {string} jwtIssuer
 * @property {string} jwtAudience
 * @property {number} accessTokenTtlSeconds
 * @property {number} refreshTokenTtlSeconds
 * @property {number} bcryptCost
 * @property {'open'|'closed'} registrationMode
 * @property {boolean} secureCookies  True when the app origin is https; enables Secure and __Host- cookies.
 * @typedef {{ provider?: 'groq', model?: string, apiKey?: string, reasoningEffort?: string, timeoutMs: number, maxOutputTokens: number, dailyBusinessLimit: number, userRequestsPer15Min: number, autopilotDailyLimit: number, autopilotConversationHourlyLimit: number, configured: boolean }} AiConfig
 * @typedef {{ appId?: string, appSecret?: string, webhookVerifyToken?: string, graphApiVersion: string, testPageId?: string, testPageAccessToken?: string, tokenEncryptionKey?: string, configured: boolean, oauth: { redirectUri?: string, loginConfigId?: string, configured: boolean } }} MessengerConfig
 */

/**
 * Validates environment variables and returns an immutable config object.
 * Throws with a list of variable names and problems (never their values) if invalid.
 * @param {Record<string, string | undefined>} [source=process.env]
 * @returns {Readonly<AppConfig>}
 */
export function loadConfig(source = process.env) {
  const result = envSchema.safeParse(source);
  const issues = result.success
    ? []
    : result.error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`);
  const database = parseAppDatabaseConfig(source, {
    isProduction: result.success && result.data.NODE_ENV === 'production',
  });
  issues.push(...database.issues);
  if (issues.length > 0) {
    const problems = issues.map((issue) => `  - ${issue}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }

  const env = result.data;
  return Object.freeze({
    env: env.NODE_ENV,
    isProduction: env.NODE_ENV === 'production',
    port: env.PORT,
    appOrigin: new URL(env.APP_ORIGIN).origin,
    logLevel: env.LOG_LEVEL,
    trustProxyHops: env.TRUST_PROXY_HOPS,
    clientIpHeader: env.CLIENT_IP_HEADER,
    database: database.config,
    auth: Object.freeze({
      jwtAccessSecret: env.JWT_ACCESS_SECRET,
      csrfSecret: env.CSRF_SECRET,
      jwtIssuer: env.JWT_ISSUER,
      jwtAudience: env.JWT_AUDIENCE,
      accessTokenTtlSeconds: env.ACCESS_TOKEN_TTL_MINUTES * 60,
      refreshTokenTtlSeconds: env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60,
      bcryptCost: env.BCRYPT_COST,
      registrationMode: env.REGISTRATION_MODE,
      secureCookies: env.APP_ORIGIN.startsWith('https://'),
    }),
    messenger: Object.freeze({
      appId: env.META_APP_ID,
      appSecret: env.META_APP_SECRET,
      webhookVerifyToken: env.META_WEBHOOK_VERIFY_TOKEN,
      graphApiVersion: env.META_GRAPH_API_VERSION,
      testPageId: env.META_TEST_PAGE_ID,
      testPageAccessToken: env.META_TEST_PAGE_ACCESS_TOKEN,
      tokenEncryptionKey: env.CHANNEL_TOKEN_ENCRYPTION_KEY ?? env.TOKEN_ENCRYPTION_KEY,
      configured: Boolean(
        env.META_TEST_PAGE_ID &&
        env.META_TEST_PAGE_ACCESS_TOKEN &&
        (env.CHANNEL_TOKEN_ENCRYPTION_KEY ?? env.TOKEN_ENCRYPTION_KEY),
      ),
      oauth: Object.freeze({
        redirectUri: env.META_OAUTH_REDIRECT_URI,
        loginConfigId: env.META_LOGIN_CONFIG_ID,
        configured: Boolean(env.META_OAUTH_REDIRECT_URI),
      }),
    }),
    ai: Object.freeze({
      provider: env.AI_PROVIDER,
      model: env.AI_MODEL,
      apiKey: env.GROQ_API_KEY,
      reasoningEffort: env.AI_REASONING_EFFORT,
      timeoutMs: env.AI_TIMEOUT_MS,
      maxOutputTokens: env.AI_MAX_OUTPUT_TOKENS,
      dailyBusinessLimit: env.AI_DAILY_BUSINESS_LIMIT,
      userRequestsPer15Min: env.AI_USER_REQUESTS_PER_15_MIN,
      autopilotDailyLimit: env.AI_AUTOPILOT_DAILY_LIMIT,
      autopilotConversationHourlyLimit: env.AI_AUTOPILOT_CONVERSATION_HOURLY_LIMIT,
      storefrontDailyLimit: env.AI_STOREFRONT_DAILY_LIMIT,
      configured: Boolean(env.AI_PROVIDER && env.AI_MODEL && env.GROQ_API_KEY),
    }),
    media: Object.freeze({
      driver: env.MEDIA_STORAGE_DRIVER,
      localDir: env.MEDIA_LOCAL_DIR ?? DEFAULT_MEDIA_DIR,
      maxUploadBytes: env.MEDIA_MAX_UPLOAD_BYTES,
    }),
    web: Object.freeze({ distDir: env.WEB_DIST_DIR }),
    customers: Object.freeze({
      sessionTtlSeconds: env.CUSTOMER_SESSION_DAYS * 24 * 60 * 60,
      idleSeconds: env.CUSTOMER_SESSION_IDLE_DAYS * 24 * 60 * 60,
      registrationsPerHour: env.CUSTOMER_REGISTRATIONS_PER_HOUR,
    }),
    mail: Object.freeze({
      // Development reads mail from the outbox; tests inject their own transport.
      transport: env.MAIL_TRANSPORT ?? (env.NODE_ENV === 'development' ? 'outbox' : 'disabled'),
      outboxDir: env.MAIL_OUTBOX_DIR ?? DEFAULT_MAIL_OUTBOX_DIR,
      from: env.MAIL_FROM ?? 'no-reply@localhost',
    }),
    commerce: Object.freeze({
      key: env.COMMERCE_ENCRYPTION_KEY,
      origins: (env.WOO_ALLOWED_ORIGINS ?? '')
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
      trackingTtlDays: env.ORDER_TRACKING_TTL_DAYS,
      checkoutOrdersPer10Min: env.CHECKOUT_ORDERS_PER_10_MIN,
      chatMessagesPerSession: env.WEB_CHAT_MESSAGES_PER_SESSION,
      chatRetentionDays: env.WEB_CHAT_RETENTION_DAYS,
    }),
  });
}
