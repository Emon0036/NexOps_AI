const GRAPH_HOST = 'https://graph.facebook.com';
const READ_PAGE_LIMIT = 100;
const MAX_CONVERSATION_PAGES = 4;
const MAX_MESSAGE_PAGES = 2;
const MAX_ACCOUNT_PAGES = 3;
/** Webhook fields the inbox consumes; nothing else is subscribed. */
export const PAGE_WEBHOOK_FIELDS = Object.freeze([
  'messages',
  'message_echoes',
  'message_deliveries',
  'message_reads',
]);

export class MetaApiError extends Error {
  constructor(status, code, transient = false) {
    super('Meta Graph API request failed.');
    this.name = 'MetaApiError';
    this.status = status;
    this.code = code;
    this.transient = transient;
  }
}

export function createMetaClient({ version, fetchImpl = fetch, timeoutMs = 10_000 }) {
  if (!/^v\d+\.\d+$/.test(version)) throw new TypeError('Invalid Meta Graph API version.');

  async function request(method, path, token, params = {}, body) {
    const safePath = path
      .split('/')
      .map((part) => encodeURIComponent(part))
      .join('/');
    const url = new URL(`${version}/${safePath}`, `${GRAPH_HOST}/`);
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
    }

    let response;
    try {
      response = await fetchImpl(url, {
        method,
        headers: {
          Accept: 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new MetaApiError(0, 'META_UNAVAILABLE', true);
    }

    let data;
    try {
      data = await response.json();
    } catch {
      throw new MetaApiError(response.status, 'META_INVALID_RESPONSE', response.status >= 500);
    }
    if (!response.ok || data?.error) {
      const code = String(data?.error?.code ?? 'META_REQUEST_FAILED').slice(0, 80);
      throw new MetaApiError(
        response.status,
        code,
        response.status === 429 || response.status >= 500,
      );
    }
    return data;
  }

  async function readWithRetry(path, token, params) {
    let attempt = 0;
    while (true) {
      try {
        return await request('GET', path, token, params);
      } catch (error) {
        if (!(error instanceof MetaApiError) || !error.transient || attempt >= 2) throw error;
        attempt += 1;
        await new Promise((resolve) => setTimeout(resolve, 150 * attempt));
      }
    }
  }

  return {
    async verifyPage(pageId, token) {
      const page = await readWithRetry('me', token, { fields: 'id,name' });
      if (String(page.id) !== String(pageId)) {
        const error = new MetaApiError(403, 'PAGE_TOKEN_MISMATCH');
        throw error;
      }
      return { id: String(page.id), name: String(page.name ?? 'Facebook Page').slice(0, 160) };
    },

    async listConversations(pageId, token) {
      const conversations = [];
      let after;
      for (let index = 0; index < MAX_CONVERSATION_PAGES; index += 1) {
        const data = await readWithRetry(`${pageId}/conversations`, token, {
          platform: 'messenger',
          fields: 'id,updated_time,participants',
          limit: READ_PAGE_LIMIT,
          after,
        });
        for (const item of data.data ?? []) {
          conversations.push({
            id: String(item.id),
            updatedAt: item.updated_time ?? null,
            participants: (item.participants?.data ?? []).map((p) => ({
              id: String(p.id),
              name: String(p.name ?? 'Messenger user').slice(0, 160),
            })),
          });
        }
        after = data.paging?.cursors?.after;
        if (!after || !data.paging?.next) break;
      }
      return conversations;
    },

    async listMessages(conversationId, token) {
      const messages = [];
      let after;
      for (let index = 0; index < MAX_MESSAGE_PAGES; index += 1) {
        const data = await readWithRetry(`${conversationId}/messages`, token, {
          fields: 'id,message,from,created_time',
          limit: READ_PAGE_LIMIT,
          after,
        });
        for (const item of data.data ?? []) {
          if (typeof item.message !== 'string' || typeof item.created_time !== 'string') continue;
          messages.push({
            id: String(item.id),
            text: item.message.slice(0, 2000),
            senderId: String(item.from?.id ?? ''),
            senderName: String(item.from?.name ?? 'Messenger user').slice(0, 160),
            sentAt: item.created_time,
          });
        }
        after = data.paging?.cursors?.after;
        if (!after || !data.paging?.next) break;
      }
      return messages;
    },

    /** Server-side authorization-code exchange. The app secret never leaves the server. */
    async exchangeCode({ appId, appSecret, redirectUri, code }) {
      const data = await request('GET', 'oauth/access_token', null, {
        client_id: appId,
        client_secret: appSecret,
        redirect_uri: redirectUri,
        code,
      });
      if (typeof data.access_token !== 'string' || data.access_token.length === 0) {
        throw new MetaApiError(502, 'META_INVALID_RESPONSE');
      }
      return data.access_token;
    },

    /** Exchanges a short-lived user token so the Page tokens derived from it do not expire. */
    async exchangeLongLivedUserToken({ appId, appSecret, token }) {
      const data = await request('GET', 'oauth/access_token', null, {
        grant_type: 'fb_exchange_token',
        client_id: appId,
        client_secret: appSecret,
        fb_exchange_token: token,
      });
      if (typeof data.access_token !== 'string' || data.access_token.length === 0) {
        throw new MetaApiError(502, 'META_INVALID_RESPONSE');
      }
      return data.access_token;
    },

    /** Permissions the person actually granted (declined or expired ones are excluded). */
    async grantedPermissions(userToken) {
      const data = await readWithRetry('me/permissions', userToken, { limit: 100 });
      return new Set(
        (data.data ?? [])
          .filter((item) => item?.status === 'granted' && typeof item.permission === 'string')
          .map((item) => item.permission),
      );
    },

    /** Pages the person manages, with Page tokens. Only Pages with the MESSAGING task qualify. */
    async listManagedPages(userToken) {
      const pages = [];
      let after;
      for (let index = 0; index < MAX_ACCOUNT_PAGES; index += 1) {
        const data = await readWithRetry('me/accounts', userToken, {
          fields: 'id,name,access_token,tasks',
          limit: READ_PAGE_LIMIT,
          after,
        });
        for (const item of data.data ?? []) {
          const id = String(item?.id ?? '');
          const tasks = Array.isArray(item?.tasks) ? item.tasks : [];
          if (!/^\d{1,100}$/.test(id) || typeof item.access_token !== 'string') continue;
          if (item.access_token.length === 0 || item.access_token.length > 4096) continue;
          pages.push({
            id,
            name: String(item.name ?? 'Facebook Page').slice(0, 160),
            token: item.access_token,
            canMessage: tasks.includes('MESSAGING'),
          });
        }
        after = data.paging?.cursors?.after;
        if (!after || !data.paging?.next) break;
      }
      return pages;
    },

    /**
     * Reads the Page with its own saved token. Meta answers only while the token is valid, which
     * requires that someone with a task on the Page still authorizes this app (read-only).
     */
    async getPage(pageId, pageToken) {
      const data = await readWithRetry(String(pageId), pageToken, { fields: 'id,name' });
      return { id: String(data?.id ?? ''), name: String(data?.name ?? '').slice(0, 160) };
    },

    /** Subscribes this app to the Page's message webhooks. Not retried: it changes Meta state. */
    async subscribePage(pageId, pageToken) {
      const data = await request('POST', `${pageId}/subscribed_apps`, pageToken, {
        subscribed_fields: PAGE_WEBHOOK_FIELDS.join(','),
      });
      return data?.success === true || data?.success === 'true';
    },

    async unsubscribePage(pageId, pageToken) {
      const data = await request('DELETE', `${pageId}/subscribed_apps`, pageToken);
      return data?.success === true || data?.success === 'true';
    },

    /**
     * Reads the name of someone who messaged the Page (User Profile API, Page token). Meta returns
     * an empty object when the app lacks Business Asset User Profile Access or the person's
     * profile is not available; that yields null. Only the name is requested: no picture,
     * locale, gender or timezone. Not retried: a later message triggers the next attempt.
     * @returns {Promise<string | null>}
     */
    async getUserName(psid, pageToken) {
      const data = await request('GET', psid, pageToken, { fields: 'first_name,last_name' });
      const parts = [data?.first_name, data?.last_name]
        .filter((part) => typeof part === 'string')
        .map((part) =>
          [...part]
            .filter((character) => {
              const code = character.charCodeAt(0);
              return code >= 0x20 && code !== 0x7f;
            })
            .join('')
            .trim(),
        )
        .filter(Boolean);
      const name = parts.join(' ').slice(0, 160).trim();
      return name || null;
    },

    async sendText(pageId, recipientId, text, token) {
      return request(
        'POST',
        `${pageId}/messages`,
        token,
        { messaging_type: 'RESPONSE' },
        { recipient: { id: recipientId }, message: { text } },
      );
    },
  };
}
