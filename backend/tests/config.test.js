import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config/env.js';
import { createLogger } from '../src/shared/logger.js';
import { TEST_AUTH_ENV, UNREACHABLE_DB_ENV } from './helpers.js';

const DB = { ...UNREACHABLE_DB_ENV, ...TEST_AUTH_ENV, BCRYPT_COST: '12' };
const PRODUCTION = { ...DB, REGISTRATION_MODE: 'closed' };

describe('loadConfig', () => {
  it('applies defaults for optional variables', () => {
    const config = loadConfig({ APP_ORIGIN: 'http://localhost:5173/', ...DB });

    expect(config).toEqual({
      env: 'development',
      isProduction: false,
      port: 4000,
      appOrigin: 'http://localhost:5173',
      logLevel: 'info',
      trustProxyHops: 0,
      database: {
        host: '127.0.0.1',
        port: 1,
        database: 'nexops_unreachable',
        user: 'unit_test',
        password: 'unit-test-password',
        sslMode: 'verify',
        caPath: undefined,
        connectionLimit: 5,
      },
      auth: {
        jwtAccessSecret: TEST_AUTH_ENV.JWT_ACCESS_SECRET,
        csrfSecret: TEST_AUTH_ENV.CSRF_SECRET,
        jwtIssuer: 'nexops-api',
        jwtAudience: 'nexops-web',
        accessTokenTtlSeconds: 900,
        refreshTokenTtlSeconds: 604800,
        bcryptCost: 12,
        registrationMode: 'open',
        secureCookies: false,
      },
      messenger: {
        appId: undefined,
        appSecret: undefined,
        webhookVerifyToken: undefined,
        graphApiVersion: 'v27.0',
        testPageId: undefined,
        testPageAccessToken: undefined,
        tokenEncryptionKey: undefined,
        configured: false,
        oauth: { redirectUri: undefined, loginConfigId: undefined, configured: false },
      },
      ai: {
        provider: undefined,
        model: undefined,
        apiKey: undefined,
        reasoningEffort: undefined,
        timeoutMs: 20000,
        maxOutputTokens: 600,
        dailyBusinessLimit: 200,
        userRequestsPer15Min: 20,
        autopilotDailyLimit: 100,
        autopilotConversationHourlyLimit: 10,
        configured: false,
      },
    });
    expect(Object.isFrozen(config.database)).toBe(true);
    expect(Object.isFrozen(config)).toBe(true);
  });

  it('fails closed when a required variable is missing', () => {
    expect(() => loadConfig({})).toThrow(/APP_ORIGIN/);
    expect(() => loadConfig({ APP_ORIGIN: 'http://localhost:5173' })).toThrow(
      /DB_HOST[\s\S]*DB_NAME[\s\S]*DB_USER[\s\S]*DB_PASSWORD/,
    );
  });

  it.each([
    [{ PORT: 'abc' }, /PORT/],
    [{ PORT: '70000' }, /PORT/],
    [{ NODE_ENV: 'staging' }, /NODE_ENV/],
    [{ APP_ORIGIN: 'javascript:alert(1)' }, /APP_ORIGIN/],
    [{ TRUST_PROXY_HOPS: '-1' }, /TRUST_PROXY_HOPS/],
  ])('rejects invalid values %o', (overrides, pattern) => {
    expect(() => loadConfig({ APP_ORIGIN: 'http://localhost:5173', ...DB, ...overrides })).toThrow(
      pattern,
    );
  });

  it('requires an https origin in production', () => {
    expect(() =>
      loadConfig({ NODE_ENV: 'production', APP_ORIGIN: 'http://app.example.com', ...PRODUCTION }),
    ).toThrow(/APP_ORIGIN: must use https in production/);
    expect(
      loadConfig({ NODE_ENV: 'production', APP_ORIGIN: 'https://app.example.com', ...PRODUCTION })
        .isProduction,
    ).toBe(true);
  });

  it('fails closed without the auth secrets', () => {
    const { JWT_ACCESS_SECRET, CSRF_SECRET, ...withoutSecrets } = DB;
    expect(JWT_ACCESS_SECRET && CSRF_SECRET).toBeTruthy();
    expect(() => loadConfig({ APP_ORIGIN: 'http://localhost:5173', ...withoutSecrets })).toThrow(
      /JWT_ACCESS_SECRET[\s\S]*CSRF_SECRET/,
    );
  });

  it('accepts empty optional Meta settings without requiring them at startup', () => {
    const config = loadConfig({
      APP_ORIGIN: 'http://localhost:5173',
      ...DB,
      META_APP_ID: '',
      META_APP_SECRET: '',
      TOKEN_ENCRYPTION_KEY: '',
    });
    expect(config.messenger.configured).toBe(false);
    expect(config.messenger.graphApiVersion).toBe('v27.0');
  });

  it('requires the Meta app secret when webhook verification is enabled', () => {
    const base = { APP_ORIGIN: 'http://localhost:5173', ...DB };
    expect(() =>
      loadConfig({
        ...base,
        META_WEBHOOK_VERIFY_TOKEN: 'webhook-verify-token-0123456789-abcdefghijk',
      }),
    ).toThrow(/META_APP_SECRET: is required/);
    expect(
      loadConfig({
        ...base,
        META_APP_SECRET: 'test-meta-app-secret',
        META_WEBHOOK_VERIFY_TOKEN: 'webhook-verify-token-0123456789-abcdefghijk',
      }).messenger.webhookVerifyToken,
    ).toBe('webhook-verify-token-0123456789-abcdefghijk');
  });

  it('requires Page ID, Page token and a valid encryption key as a set', () => {
    const key = Buffer.alloc(32).toString('base64');
    const base = { APP_ORIGIN: 'http://localhost:5173', ...DB };
    expect(() => loadConfig({ ...base, META_TEST_PAGE_ID: '123' })).toThrow(
      /META_TEST_PAGE_ID and META_TEST_PAGE_ACCESS_TOKEN/,
    );
    expect(() =>
      loadConfig({
        ...base,
        META_TEST_PAGE_ID: '123',
        META_TEST_PAGE_ACCESS_TOKEN: 'test-page-token',
      }),
    ).toThrow(/CHANNEL_TOKEN_ENCRYPTION_KEY: is required/);
    expect(
      loadConfig({
        ...base,
        META_TEST_PAGE_ID: '123',
        META_TEST_PAGE_ACCESS_TOKEN: 'test-page-token',
        TOKEN_ENCRYPTION_KEY: key,
      }).messenger.configured,
    ).toBe(true);
    expect(() =>
      loadConfig({
        ...base,
        TOKEN_ENCRYPTION_KEY: 'not-a-32-byte-key',
      }),
    ).toThrow(/TOKEN_ENCRYPTION_KEY/);
  });

  it('accepts only the exact OAuth callback on the app origin, with the settings it needs', () => {
    const key = Buffer.alloc(32, 3).toString('base64');
    const base = {
      APP_ORIGIN: 'http://localhost:5173',
      ...DB,
      META_APP_ID: '1234567890',
      META_APP_SECRET: 'test-meta-app-secret',
      TOKEN_ENCRYPTION_KEY: key,
    };
    const ok = loadConfig({
      ...base,
      META_OAUTH_REDIRECT_URI: 'http://localhost:5173/oauth/meta/callback',
    });
    expect(ok.messenger.oauth).toEqual({
      redirectUri: 'http://localhost:5173/oauth/meta/callback',
      loginConfigId: undefined,
      configured: true,
    });
    for (const redirect of [
      'https://evil.example/oauth/meta/callback',
      'http://localhost:5173/oauth/meta/callback/',
      'http://localhost:5173/oauth/meta/callback?next=/x',
      'http://localhost:5174/oauth/meta/callback',
      'http://localhost:5173/other',
    ]) {
      expect(() => loadConfig({ ...base, META_OAUTH_REDIRECT_URI: redirect })).toThrow(
        /META_OAUTH_REDIRECT_URI: must be exactly APP_ORIGIN/,
      );
    }
    const redirect = { META_OAUTH_REDIRECT_URI: 'http://localhost:5173/oauth/meta/callback' };
    expect(() => loadConfig({ ...base, ...redirect, META_APP_ID: '' })).toThrow(
      /META_APP_ID: is required when META_OAUTH_REDIRECT_URI/,
    );
    expect(() => loadConfig({ ...base, ...redirect, META_APP_SECRET: '' })).toThrow(
      /META_APP_SECRET: is required when META_OAUTH_REDIRECT_URI/,
    );
    expect(() => loadConfig({ ...base, ...redirect, TOKEN_ENCRYPTION_KEY: '' })).toThrow(
      /CHANNEL_TOKEN_ENCRYPTION_KEY: is required when META_OAUTH_REDIRECT_URI/,
    );
    expect(() => loadConfig({ ...base, META_LOGIN_CONFIG_ID: '42' })).toThrow(
      /META_OAUTH_REDIRECT_URI: is required when META_LOGIN_CONFIG_ID/,
    );
    expect(() => loadConfig({ ...base, ...redirect, META_LOGIN_CONFIG_ID: 'abc' })).toThrow(
      /META_LOGIN_CONFIG_ID/,
    );
  });

  it.each([
    [{ JWT_ACCESS_SECRET: 'too-short-secret' }, /JWT_ACCESS_SECRET/],
    [{ CSRF_SECRET: 'change-me-'.repeat(5) }, /CSRF_SECRET: looks like a placeholder/],
    [{ CSRF_SECRET: TEST_AUTH_ENV.JWT_ACCESS_SECRET }, /CSRF_SECRET: must differ/],
    [{ BCRYPT_COST: '10' }, /BCRYPT_COST: must be at least 12/],
    [{ BCRYPT_COST: '16' }, /BCRYPT_COST/],
    [{ ACCESS_TOKEN_TTL_MINUTES: '120' }, /ACCESS_TOKEN_TTL_MINUTES/],
    [{ REFRESH_TOKEN_TTL_DAYS: '0' }, /REFRESH_TOKEN_TTL_DAYS/],
    [{ REGISTRATION_MODE: 'invite' }, /REGISTRATION_MODE/],
  ])('rejects unsafe auth settings %o', (overrides, pattern) => {
    expect(() => loadConfig({ APP_ORIGIN: 'http://localhost:5173', ...DB, ...overrides })).toThrow(
      pattern,
    );
  });

  it('enables AI only with an allowlisted provider, a model and a key, never leaking them', () => {
    const base = { APP_ORIGIN: 'http://localhost:5173', ...DB };
    const key = 'gsk_test_only_key_0123456789abcdef';
    const ok = loadConfig({
      ...base,
      AI_PROVIDER: 'groq',
      AI_MODEL: 'qwen/test-model',
      GROQ_API_KEY: key,
    });
    expect(ok.ai).toMatchObject({ provider: 'groq', model: 'qwen/test-model', configured: true });

    expect(() => loadConfig({ ...base, AI_PROVIDER: 'groq', AI_MODEL: 'qwen/test-model' })).toThrow(
      /GROQ_API_KEY: is required when AI_PROVIDER is set/,
    );
    expect(() => loadConfig({ ...base, AI_PROVIDER: 'groq', GROQ_API_KEY: key })).toThrow(
      /AI_MODEL: is required when AI_PROVIDER is set/,
    );
    expect(() => loadConfig({ ...base, AI_PROVIDER: 'openai-compatible' })).toThrow(/AI_PROVIDER/);
    expect(() =>
      loadConfig({ ...base, AI_MODEL: 'https://evil.example/model', GROQ_API_KEY: key }),
    ).toThrow(/AI_MODEL/);
    expect(() => loadConfig({ ...base, AI_BASE_URL: 'https://evil.example' })).not.toThrow();
    expect(loadConfig({ ...base, AI_BASE_URL: 'https://evil.example' }).ai).not.toHaveProperty(
      'baseUrl',
    );
    let message = '';
    try {
      loadConfig({ ...base, AI_PROVIDER: 'groq', AI_MODEL: 'bad model', GROQ_API_KEY: key });
    } catch (error) {
      message = error.message;
    }
    expect(message).toMatch(/AI_MODEL/);
    expect(message).not.toContain(key);
  });

  it('allows a low bcrypt cost only under NODE_ENV=test', () => {
    const env = { APP_ORIGIN: 'http://localhost:5173', ...DB, BCRYPT_COST: '4' };
    expect(loadConfig({ ...env, NODE_ENV: 'test' }).auth.bcryptCost).toBe(4);
    expect(() => loadConfig({ ...env, NODE_ENV: 'development' })).toThrow(/BCRYPT_COST/);
  });

  it('refuses open registration in production and uses secure cookies over https', () => {
    const env = { NODE_ENV: 'production', APP_ORIGIN: 'https://app.example.com', ...DB };
    expect(() => loadConfig({ ...env, REGISTRATION_MODE: 'open' })).toThrow(
      /REGISTRATION_MODE: must be 'closed'/,
    );
    expect(() => loadConfig(env)).toThrow(/REGISTRATION_MODE/);
    expect(loadConfig({ ...env, REGISTRATION_MODE: 'closed' }).auth.secureCookies).toBe(true);
  });

  it('never includes variable values in the error message', () => {
    expect(() =>
      loadConfig({ APP_ORIGIN: 'http://localhost:5173', ...DB, PORT: 'super-secret-value' }),
    ).toThrow(expect.objectContaining({ message: expect.not.stringContaining('super-secret') }));
  });
});

describe('logger redaction', () => {
  it('redacts credentials, tokens, cookies and auth headers', () => {
    const lines = [];
    const sink = new Writable({
      write(chunk, encoding, callback) {
        lines.push(chunk.toString());
        callback();
      },
    });
    const logger = createLogger({ logLevel: 'info' }, sink);

    logger.info(
      {
        password: 'pw-123',
        user: { email: 'a@example.com', password: 'pw-456', refreshToken: 'rt-789' },
        headers: { authorization: 'Bearer abc.def', cookie: 'sid=xyz', 'set-cookie': 'sid=xyz' },
        apiKey: 'key-000',
      },
      'test entry',
    );

    const output = lines.join('');
    for (const secret of ['pw-123', 'pw-456', 'rt-789', 'abc.def', 'sid=xyz', 'key-000']) {
      expect(output).not.toContain(secret);
    }
    expect(output).toContain('[REDACTED]');
    expect(output).toContain('a@example.com');
  });
});
