import { decryptPageToken } from '../messenger/messenger.crypto.js';
import { MetaApiError, createMetaClient } from '../messenger/meta.client.js';

/** How long a successful Page check authorizes a store link before it must be re-verified. */
export const PAGE_RIGHTS_TTL_DAYS = 30;

/**
 * Live check that the Page connection behind a channel still works: the saved Page token is
 * decrypted server-side and Meta must return the same Page for it. Read-only; the token never
 * leaves this function. Returns { ok, reason } and never throws for provider failures, so the
 * caller can show the reason in a preview.
 * @param {import('../../config/env.js').AppConfig} config
 */
export async function verifyPageRights(config, channel) {
  if (channel.status !== 'connected' || !channel.token_ciphertext) {
    return { ok: false, reason: 'PAGE_NOT_CONNECTED' };
  }
  if (!config.messenger.tokenEncryptionKey) {
    return { ok: false, reason: 'PAGE_CHECK_UNAVAILABLE' };
  }
  let token;
  try {
    token = decryptPageToken(
      {
        ciphertext: channel.token_ciphertext,
        nonce: channel.token_nonce,
        authTag: channel.token_auth_tag,
      },
      config.messenger.tokenEncryptionKey,
    );
  } catch {
    return { ok: false, reason: 'PAGE_TOKEN_UNREADABLE' };
  }
  try {
    const meta = createMetaClient({ version: config.messenger.graphApiVersion });
    const page = await meta.getPage(channel.external_account_id, token);
    if (page.id !== String(channel.external_account_id)) {
      return { ok: false, reason: 'PAGE_MISMATCH' };
    }
    return { ok: true, reason: null };
  } catch (error) {
    if (error instanceof MetaApiError) {
      if (error.transient) return { ok: false, reason: 'PAGE_CHECK_UNAVAILABLE' };
      return { ok: false, reason: 'PAGE_RIGHTS_REJECTED' };
    }
    return { ok: false, reason: 'PAGE_CHECK_UNAVAILABLE' };
  }
}
