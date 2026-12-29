import { Server } from 'socket.io';
import { findActiveSessionUser } from '../modules/auth/auth.repository.js';
import { cookieNames } from '../shared/security/cookies.js';
import { hasCapability } from '../shared/security/permissions.js';
import { verifyAccessToken } from '../shared/security/tokens.js';

const BUSINESS_ID_PATTERN = /^[1-9]\d{0,19}$/;
const MAX_BUSINESS_ROOMS = 10;
const REVALIDATE_INTERVAL_MS = 30_000;

function cookieValue(header, name) {
  if (typeof header !== 'string') return null;
  let value = null;
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0 || part.slice(0, separator).trim() !== name) continue;
    if (value !== null) return null;
    try {
      value = decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      return null;
    }
  }
  return value;
}

function acknowledgement(callback, result) {
  if (typeof callback === 'function') callback(result);
}

async function activeSession(db, claims) {
  return (await findActiveSessionUser(db, claims)) !== null;
}

async function activeInboxMembership(db, businessId, userId) {
  const [rows] = await db.execute(
    `SELECT m.role
       FROM business_members m
       JOIN businesses b ON b.id=m.business_id
      WHERE m.business_id=? AND m.user_id=?
        AND m.status='active' AND b.status='active'`,
    [businessId, userId],
  );
  return rows[0]?.role ?? null;
}

/**
 * Attaches cookie/session-authenticated Socket.IO rooms to the HTTP server.
 * Room events contain identifiers only; the REST API remains the source of message contents.
 */
export function attachRealtimeServer(
  httpServer,
  { config, db, logger, revalidateIntervalMs = REVALIDATE_INTERVAL_MS },
) {
  const io = new Server(httpServer, {
    cors: { origin: config.appOrigin, credentials: true },
    allowRequest(request, callback) {
      callback(null, request.headers.origin === config.appOrigin);
    },
    maxHttpBufferSize: 10_000,
    serveClient: false,
  });
  let revalidationActive = false;
  const names = cookieNames(config.auth);

  io.use(async (socket, next) => {
    if (socket.handshake.headers.origin !== config.appOrigin) {
      next(new Error('unauthorized'));
      return;
    }
    const token = cookieValue(socket.handshake.headers.cookie, names.access);
    try {
      const claims = await verifyAccessToken(config.auth, token);
      if (!claims || !(await activeSession(db, claims))) {
        next(new Error('unauthorized'));
        return;
      }
      socket.data.auth = claims;
      socket.data.businessIds = new Set();
      next();
    } catch (error) {
      logger.error(
        { code: error?.code ?? 'SOCKET_AUTH_FAILED' },
        'Socket.IO authentication failed',
      );
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    socket.on('business:join', (payload, callback) => {
      void (async () => {
        const businessId = payload?.businessId;
        if (
          !payload ||
          typeof payload !== 'object' ||
          Array.isArray(payload) ||
          typeof businessId !== 'string' ||
          !BUSINESS_ID_PATTERN.test(businessId)
        ) {
          acknowledgement(callback, { ok: false, code: 'INVALID_BUSINESS' });
          return;
        }
        if (!(await activeSession(db, socket.data.auth))) {
          socket.disconnect(true);
          return;
        }
        const role = await activeInboxMembership(db, businessId, socket.data.auth.userId);
        if (!role) {
          acknowledgement(callback, { ok: false, code: 'NOT_FOUND' });
          return;
        }
        if (!hasCapability(role, 'inbox.read')) {
          acknowledgement(callback, { ok: false, code: 'FORBIDDEN' });
          return;
        }
        if (
          !socket.data.businessIds.has(businessId) &&
          socket.data.businessIds.size >= MAX_BUSINESS_ROOMS
        ) {
          acknowledgement(callback, { ok: false, code: 'TOO_MANY_BUSINESSES' });
          return;
        }
        await socket.join(`inbox:${businessId}`);
        socket.data.businessIds.add(businessId);
        acknowledgement(callback, { ok: true });
      })().catch((error) => {
        logger.error({ code: error?.code ?? 'SOCKET_JOIN_FAILED' }, 'Socket.IO room join failed');
        acknowledgement(callback, { ok: false, code: 'INTERNAL_ERROR' });
      });
    });

    socket.on('business:leave', (payload, callback) => {
      const businessId = payload?.businessId;
      if (typeof businessId !== 'string' || !BUSINESS_ID_PATTERN.test(businessId)) {
        acknowledgement(callback, { ok: false, code: 'INVALID_BUSINESS' });
        return;
      }
      socket.leave(`inbox:${businessId}`);
      socket.data.businessIds.delete(businessId);
      acknowledgement(callback, { ok: true });
    });
  });

  const revalidationTimer = setInterval(async () => {
    if (revalidationActive) return;
    revalidationActive = true;
    try {
      for (const socket of io.sockets.sockets.values()) {
        try {
          if (!(await activeSession(db, socket.data.auth))) {
            socket.disconnect(true);
            continue;
          }
          for (const businessId of socket.data.businessIds) {
            const role = await activeInboxMembership(db, businessId, socket.data.auth.userId);
            if (!role || !hasCapability(role, 'inbox.read')) {
              socket.leave(`inbox:${businessId}`);
              socket.data.businessIds.delete(businessId);
            }
          }
        } catch (error) {
          logger.error(
            { code: error?.code ?? 'SOCKET_REVALIDATION_FAILED' },
            'Socket.IO authorization revalidation failed',
          );
          socket.disconnect(true);
        }
      }
    } finally {
      revalidationActive = false;
    }
  }, revalidateIntervalMs);
  revalidationTimer.unref();

  return {
    io,
    close(callback) {
      clearInterval(revalidationTimer);
      io.close(callback);
    },
  };
}
