/**
 * The single HTTP client for the NexOps API. All feature code must call the backend through it.
 *
 * - Same-origin requests (Vite proxy locally, reverse proxy in production) with cookies. Auth
 *   tokens live only in HttpOnly cookies; nothing is stored in localStorage or the URL.
 * - CSRF: state-changing requests carry the X-CSRF-Token header. The token is fetched from
 *   GET /auth/csrf, kept in memory only, and replaced when sign-in returns a new one.
 * - Refresh: a 401 triggers ONE shared POST /auth/refresh (parallel requests wait for the same
 *   one), then the request is retried once. If refresh fails, session-expired listeners run.
 *   Store customer sessions (401 CUSTOMER_UNAUTHENTICATED) are separate and never refreshed.
 */

const API_BASE = '/api/v1';
const DEFAULT_TIMEOUT_MS = 15_000;
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
/** Paths whose 401 means "wrong credentials" or "no session", never "refresh and retry". */
const NO_REFRESH_PATHS = new Set(['/auth/login', '/auth/register', '/auth/refresh', '/auth/csrf']);

/** Error thrown for any failed API call, carrying the server's error envelope when present. */
export class ApiError extends Error {
  /**
   * @param {number} status HTTP status (0 for network failures or timeouts).
   * @param {string} code Machine-readable error code.
   * @param {string} message Safe, user-presentable message.
   * @param {string} [requestId] Server request ID, for support correlation.
   * @param {unknown} [details] Safe details, e.g. validation issues.
   */
  constructor(status, code, message, requestId, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.details = details;
  }
}

let csrfToken = null;
let csrfRequest = null;
let refreshRequest = null;
const sessionExpiredListeners = new Set();

/**
 * Runs `listener` when the session can no longer be refreshed.
 * @param {() => void} listener
 * @returns {() => void} unsubscribe
 */
export function onSessionExpired(listener) {
  sessionExpiredListeners.add(listener);
  return () => sessionExpiredListeners.delete(listener);
}

/** Clears in-memory client state. Used by tests. */
export function resetApiClient() {
  csrfToken = null;
  csrfRequest = null;
  refreshRequest = null;
  sessionExpiredListeners.clear();
}

/** One fetch with timeout; returns the response and parsed JSON (or null). */
async function send(
  path,
  { method = 'GET', body, file, download = false, signal, timeoutMs, csrf } = {},
) {
  const timeoutSignal = AbortSignal.timeout(timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const headers = { Accept: 'application/json' };
  if (file) headers['Content-Type'] = file.type;
  else if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (csrf) headers['X-CSRF-Token'] = csrf;

  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: file ?? (body === undefined ? undefined : JSON.stringify(body)),
      credentials: 'include',
      signal: signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError(0, 'NETWORK_ERROR', 'Could not reach the server.');
  }

  // A failed download still answers with the usual JSON error.
  if (download && response.ok) return { response, data: await response.blob() };

  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  return { response, data };
}

/** Returns the CSRF token, fetching it once (shared by concurrent callers). */
async function ensureCsrfToken({ force = false } = {}) {
  if (csrfToken && !force) return csrfToken;
  csrfRequest ??= send('/auth/csrf')
    .then(({ response, data }) => {
      if (!response.ok || typeof data?.csrfToken !== 'string') {
        throw new ApiError(
          response.status,
          'CSRF_UNAVAILABLE',
          'Could not start a secure session.',
        );
      }
      csrfToken = data.csrfToken;
      return csrfToken;
    })
    .finally(() => {
      csrfRequest = null;
    });
  return csrfRequest;
}

/**
 * Refreshes the session once for all concurrent callers.
 * @returns {Promise<'refreshed' | 'conflict' | 'failed'>}
 */
async function refreshSession() {
  refreshRequest ??= (async () => {
    try {
      const token = await ensureCsrfToken();
      const { response } = await send('/auth/refresh', { method: 'POST', body: {}, csrf: token });
      if (response.status === 204) return 'refreshed';
      // Another tab rotated the token a moment ago; the browser already holds the new cookies.
      if (response.status === 409) return 'conflict';
      return 'failed';
    } catch {
      return 'failed';
    }
  })().finally(() => {
    refreshRequest = null;
  });
  return refreshRequest;
}

function toApiError(response, data) {
  const envelope = data?.error;
  return new ApiError(
    response.status,
    envelope?.code ?? 'HTTP_ERROR',
    envelope?.message ?? `Request failed with status ${response.status}.`,
    envelope?.requestId ?? response.headers.get('X-Request-Id') ?? undefined,
    envelope?.details,
  );
}

/**
 * Performs a JSON request against the versioned API.
 * @param {string} path Path relative to /api/v1, e.g. '/health'.
 * `file` sends a File or Blob as the raw request body with its own Content-Type (image uploads).
 * `download` returns the response body as a Blob instead of parsing it.
 * @param {{ method?: string, body?: unknown, file?: Blob, download?: boolean, signal?: AbortSignal, timeoutMs?: number }} [options]
 * @returns {Promise<any>} Parsed JSON body (or null for empty responses).
 */
export async function apiRequest(
  path,
  { method = 'GET', body, file, download, signal, timeoutMs } = {},
) {
  const upper = method.toUpperCase();
  const needsCsrf = !SAFE_METHODS.has(upper);
  const attempt = async () =>
    send(path, {
      method: upper,
      body,
      file,
      download,
      signal,
      timeoutMs,
      csrf: needsCsrf ? await ensureCsrfToken() : undefined,
    });

  let { response, data } = await attempt();

  if (needsCsrf && response.status === 403 && data?.error?.code === 'CSRF_INVALID') {
    await ensureCsrfToken({ force: true });
    ({ response, data } = await attempt());
  }

  // The public store API (/storefronts/...) never uses the staff session: a 401 there (wrong
  // shopper password, ended store session) must not refresh staff tokens or run the staff app's
  // session-expired listeners.
  const customerSession =
    path.startsWith('/storefronts/') || data?.error?.code === 'CUSTOMER_UNAUTHENTICATED';
  if (response.status === 401 && !NO_REFRESH_PATHS.has(path) && !customerSession) {
    const outcome = await refreshSession();
    if (outcome !== 'failed') ({ response, data } = await attempt());
    if (response.status === 401) {
      for (const listener of sessionExpiredListeners) listener();
    }
  }

  if (typeof data?.csrfToken === 'string') csrfToken = data.csrfToken;
  if (!response.ok) throw toApiError(response, data);
  return data;
}
