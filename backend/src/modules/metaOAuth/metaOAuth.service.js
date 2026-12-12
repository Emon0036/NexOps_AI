import { withTransaction } from '../../db/pool.js';
import { AppError } from '../../shared/errors.js';
import { hashToken, randomToken } from '../../shared/security/tokens.js';
import { insertAuditLog } from '../audit/audit.repository.js';
import { decryptPageToken, encryptPageToken } from '../messenger/messenger.crypto.js';
import { upsertVerifiedPage } from '../messenger/messenger.repository.js';
import { MetaApiError, createMetaClient } from '../messenger/meta.client.js';
import * as repo from './metaOAuth.repository.js';

/** How long the owner has to finish Facebook's dialog, and then to choose a Page. */
export const STATE_TTL_SECONDS = 10 * 60;
export const SELECTION_TTL_SECONDS = 10 * 60;

/**
 * The minimum permissions the inbox needs (Meta docs, checked 2026-12-12): list the person's
 * Pages, read Page conversations, send replies and subscribe the Page to message webhooks.
 */
export const REQUIRED_PERMISSIONS = Object.freeze([
  'pages_show_list',
  'pages_messaging',
  'pages_manage_metadata',
  'pages_read_engagement',
]);

const DIALOG_HOST = 'https://www.facebook.com';

const invalidState = () =>
  new AppError(
    400,
    'OAUTH_STATE_INVALID',
    'This Facebook connection link is invalid or was already used. Start again from Integrations.',
  );
const expiredState = () =>
  new AppError(
    400,
    'OAUTH_STATE_EXPIRED',
    'This Facebook connection took too long. Start again from Integrations.',
  );
const notOwner = () =>
  new AppError(403, 'FORBIDDEN', 'Only the business owner can connect a Facebook Page.');
const notFound = () => new AppError(404, 'NOT_FOUND', 'The requested resource was not found.');

function requireOAuth(config) {
  const { messenger } = config;
  if (
    !messenger.oauth.configured ||
    !messenger.appId ||
    !messenger.appSecret ||
    !messenger.tokenEncryptionKey
  ) {
    throw new AppError(
      503,
      'META_OAUTH_NOT_CONFIGURED',
      'Facebook login is not configured for this app.',
    );
  }
  return messenger;
}

const pagesContext = (businessId, flowId) => `meta_oauth_flow:${businessId}:${flowId}`;

function providerError(error) {
  if (!(error instanceof MetaApiError)) throw error;
  if (error.transient) {
    return new AppError(503, 'META_UNAVAILABLE', 'Facebook is temporarily unavailable. Try again.');
  }
  return new AppError(
    502,
    'META_OAUTH_FAILED',
    'Facebook did not accept the connection. Start again from Integrations.',
  );
}

/**
 * Starts the owner-only login: stores a one-time, expiring state bound to the business, user and
 * session (only its hash), and returns Facebook's dialog URL.
 */
export async function startOAuth(db, config, membership, auth, requestId) {
  const messenger = requireOAuth(config);
  await repo.expireStaleFlows(db);
  const state = randomToken();
  const flow = await withTransaction(db, async (conn) => {
    const created = await repo.insertFlow(conn, {
      businessId: membership.businessId,
      userId: auth.userId,
      sessionId: auth.sessionId,
      stateHash: hashToken(state),
      ttlSeconds: STATE_TTL_SECONDS,
    });
    await insertAuditLog(conn, {
      action: 'messenger.oauth_started',
      resourceType: 'meta_oauth_flow',
      resourceId: created.id,
      businessId: membership.businessId,
      actorUserId: auth.userId,
      requestId,
    });
    return created;
  });

  const url = new URL(`${messenger.graphApiVersion}/dialog/oauth`, `${DIALOG_HOST}/`);
  url.searchParams.set('client_id', messenger.appId);
  url.searchParams.set('redirect_uri', messenger.oauth.redirectUri);
  url.searchParams.set('state', state);
  url.searchParams.set('response_type', 'code');
  if (messenger.oauth.loginConfigId) {
    url.searchParams.set('config_id', messenger.oauth.loginConfigId);
  } else {
    url.searchParams.set('scope', REQUIRED_PERMISSIONS.join(','));
  }
  return {
    authorizationUrl: url.toString(),
    expiresAt: new Date(flow.expiresAt).toISOString(),
  };
}

/** Claims a pending flow exactly once for the signed-in user and session. */
async function claimFlow(db, auth, state) {
  const claim = await withTransaction(db, async (conn) => {
    const flow = await repo.findFlowByStateForUpdate(conn, hashToken(state));
    if (
      !flow ||
      String(flow.user_id) !== String(auth.userId) ||
      String(flow.session_id) !== String(auth.sessionId) ||
      flow.status !== 'pending'
    ) {
      return { error: invalidState() };
    }
    if (!Number(flow.live)) {
      await repo.finishFlow(conn, flow.id, 'expired');
      return { error: expiredState() };
    }
    if (!(await repo.transitionFlow(conn, flow.id, 'pending', 'exchanging'))) {
      return { error: invalidState() };
    }
    return { flowId: String(flow.id), businessId: String(flow.business_id) };
  });
  if (claim.error) throw claim.error;
  return claim;
}

async function auditOutcome(db, { flowId, businessId, auth, requestId }, outcome) {
  await insertAuditLog(db, {
    action: 'messenger.oauth_completed',
    resourceType: 'meta_oauth_flow',
    resourceId: flowId,
    businessId,
    actorUserId: auth.userId,
    requestId,
    metadata: { outcome },
  });
}

/**
 * Handles Meta's redirect (relayed by the callback page): validates the state, rechecks that the
 * caller still owns the business, exchanges the code server-side and keeps the Pages Meta
 * returned, encrypted, until the owner chooses one. No token is returned to the browser.
 */
export async function completeOAuth(db, config, auth, input, requestId) {
  const messenger = requireOAuth(config);
  const flow = await claimFlow(db, auth, input.state);
  const context = { ...flow, auth, requestId };

  if ((await repo.activeRole(db, flow.businessId, auth.userId)) !== 'owner') {
    await repo.finishFlow(db, flow.flowId, 'failed');
    throw notOwner();
  }
  if (input.error) {
    await repo.finishFlow(db, flow.flowId, 'declined');
    await auditOutcome(db, context, 'declined');
    return { outcome: 'declined', businessId: flow.businessId };
  }

  const meta = createMetaClient({ version: messenger.graphApiVersion });
  let pages;
  let missing;
  try {
    const shortLived = await meta.exchangeCode({
      appId: messenger.appId,
      appSecret: messenger.appSecret,
      redirectUri: messenger.oauth.redirectUri,
      code: input.code,
    });
    const userToken = await meta.exchangeLongLivedUserToken({
      appId: messenger.appId,
      appSecret: messenger.appSecret,
      token: shortLived,
    });
    const granted = await meta.grantedPermissions(userToken);
    missing = REQUIRED_PERMISSIONS.filter((permission) => !granted.has(permission));
    pages = missing.length === 0 ? await meta.listManagedPages(userToken) : [];
  } catch (error) {
    await repo.finishFlow(db, flow.flowId, 'failed');
    await auditOutcome(db, context, 'provider_error');
    throw providerError(error);
  }

  if (missing.length > 0) {
    await repo.finishFlow(db, flow.flowId, 'declined');
    await auditOutcome(db, context, 'permissions_missing');
    return {
      outcome: 'permissions_missing',
      businessId: flow.businessId,
      missingPermissions: missing,
    };
  }
  const eligible = pages.filter((page) => page.canMessage);
  if (eligible.length === 0) {
    await repo.finishFlow(db, flow.flowId, 'failed');
    await auditOutcome(db, context, 'no_pages');
    return { outcome: 'no_pages', businessId: flow.businessId };
  }

  const encrypted = encryptPageToken(
    JSON.stringify(eligible.map(({ id, name, token }) => ({ id, name, token }))),
    messenger.tokenEncryptionKey,
    pagesContext(flow.businessId, flow.flowId),
  );
  const expiresAt = await repo.authorizeFlow(db, flow.flowId, encrypted, SELECTION_TTL_SECONDS);
  if (!expiresAt) throw invalidState();
  await auditOutcome(db, context, 'authorized');

  const owners = await repo.activePageOwners(
    db,
    eligible.map((page) => page.id),
  );
  return {
    outcome: 'authorized',
    businessId: flow.businessId,
    flowId: flow.flowId,
    expiresAt: new Date(expiresAt).toISOString(),
    pages: eligible.map((page) => {
      const owner = owners.get(page.id);
      return {
        id: page.id,
        name: page.name,
        connection: !owner ? 'available' : owner === flow.businessId ? 'this_business' : 'other',
      };
    }),
  };
}

/**
 * Connects the chosen Page. It must come from this flow's verified Meta result; the flow must
 * belong to this business, user and session; and a Page connected elsewhere is refused.
 */
export async function selectPage(db, config, membership, auth, flowId, pageId, requestId) {
  const messenger = requireOAuth(config);
  const result = await withTransaction(db, async (conn) => {
    const flow = await repo.findFlowForUpdate(conn, membership.businessId, flowId);
    if (
      !flow ||
      String(flow.user_id) !== String(auth.userId) ||
      String(flow.session_id) !== String(auth.sessionId)
    ) {
      return { error: notFound() };
    }
    if (flow.status !== 'authorized') {
      return {
        error: new AppError(
          409,
          'OAUTH_FLOW_CLOSED',
          'This Facebook connection has already finished. Start again from Integrations.',
        ),
      };
    }
    if (!Number(flow.live)) {
      await repo.finishFlow(conn, flow.id, 'expired');
      return { error: expiredState() };
    }

    let pages;
    try {
      pages = JSON.parse(
        decryptPageToken(
          {
            ciphertext: flow.pages_ciphertext,
            nonce: flow.pages_nonce,
            authTag: flow.pages_auth_tag,
          },
          messenger.tokenEncryptionKey,
          pagesContext(membership.businessId, flow.id),
        ),
      );
    } catch {
      await repo.finishFlow(conn, flow.id, 'failed');
      return { error: invalidState() };
    }
    const page = Array.isArray(pages) ? pages.find((item) => item?.id === pageId) : undefined;
    if (!page || typeof page.token !== 'string') {
      throw new AppError(400, 'PAGE_NOT_AUTHORIZED', 'Choose one of the Pages Facebook returned.');
    }

    let channelId;
    try {
      channelId = await upsertVerifiedPage(conn, {
        businessId: membership.businessId,
        pageId: page.id,
        displayName: String(page.name).slice(0, 160),
        encrypted: encryptPageToken(page.token, messenger.tokenEncryptionKey),
      });
    } catch (error) {
      if (error.code === 'PAGE_ALREADY_CONNECTED' || error.code === 'ER_DUP_ENTRY') {
        throw new AppError(
          409,
          'PAGE_ALREADY_CONNECTED',
          'This Facebook Page is already connected to another business.',
        );
      }
      throw error;
    }
    await repo.finishFlow(conn, flow.id, 'completed');
    await insertAuditLog(conn, {
      action: 'messenger.channel_connected',
      resourceType: 'channel',
      resourceId: channelId,
      businessId: membership.businessId,
      actorUserId: auth.userId,
      requestId,
      metadata: { platform: 'facebook_messenger', method: 'oauth' },
    });
    return { channelId, page };
  });
  if (result.error) throw result.error;

  // Meta state changes happen after the commit, never inside a database transaction.
  const meta = createMetaClient({ version: messenger.graphApiVersion });
  let subscribed;
  try {
    subscribed = await meta.subscribePage(result.page.id, result.page.token);
  } catch {
    subscribed = false;
  }
  await repo.setWebhookSubscribed(db, membership.businessId, result.channelId, subscribed);
  await insertAuditLog(db, {
    action: 'messenger.webhook_subscription',
    resourceType: 'channel',
    resourceId: result.channelId,
    businessId: membership.businessId,
    actorUserId: auth.userId,
    requestId,
    metadata: { outcome: subscribed ? 'subscribed' : 'failed' },
  });

  return {
    channel: {
      id: result.channelId,
      platform: 'facebook_messenger',
      pageId: result.page.id,
      pageName: String(result.page.name).slice(0, 160),
      status: 'connected',
      webhookSubscribed: subscribed,
    },
  };
}
