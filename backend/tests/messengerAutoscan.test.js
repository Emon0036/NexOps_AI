import { describe, expect, it, vi } from 'vitest';
import {
  runAutoScanBatch,
  WATCHED_SCAN_INTERVAL_MS,
} from '../src/modules/messenger/messenger.autoscan.js';
import {
  isAutopilotTriggerEligible,
  shouldFetchConversation,
} from '../src/modules/messenger/messenger.service.js';

const NOW = new Date('2026-12-29T12:00:00.000Z').valueOf();
const minutesAgo = (minutes) => new Date(NOW - minutes * 60_000);

describe('sync fetch window', () => {
  it('fetches everything on the first sync or without an updated time', () => {
    expect(shouldFetchConversation({ updatedAt: minutesAgo(500), previousSyncedAt: null })).toBe(
      true,
    );
    expect(shouldFetchConversation({ updatedAt: null, previousSyncedAt: minutesAgo(1) })).toBe(
      true,
    );
  });

  it('skips conversations untouched since before the grace window', () => {
    expect(
      shouldFetchConversation({ updatedAt: minutesAgo(30), previousSyncedAt: minutesAgo(1) }),
    ).toBe(false);
    // Inside the 5-minute overlap the conversation is re-checked, not trusted away.
    expect(
      shouldFetchConversation({ updatedAt: minutesAgo(4), previousSyncedAt: minutesAgo(1) }),
    ).toBe(true);
    expect(
      shouldFetchConversation({ updatedAt: minutesAgo(0), previousSyncedAt: minutesAgo(1) }),
    ).toBe(true);
  });
});

describe('auto-pilot trigger eligibility from sync', () => {
  it('accepts a new message after the previous sync, rejects backlog and old messages', () => {
    const previousSyncedAt = minutesAgo(2);
    expect(isAutopilotTriggerEligible({ sentAt: minutesAgo(1), previousSyncedAt, now: NOW })).toBe(
      true,
    );
    expect(isAutopilotTriggerEligible({ sentAt: minutesAgo(30), previousSyncedAt, now: NOW })).toBe(
      false,
    );
    expect(
      isAutopilotTriggerEligible({
        sentAt: new Date(NOW - 25 * 60 * 60_000),
        previousSyncedAt: null,
        now: NOW,
      }),
    ).toBe(false);
  });

  it('on the first sync only very recent messages may start the auto-pilot', () => {
    expect(
      isAutopilotTriggerEligible({ sentAt: minutesAgo(5), previousSyncedAt: null, now: NOW }),
    ).toBe(true);
    expect(
      isAutopilotTriggerEligible({ sentAt: minutesAgo(60), previousSyncedAt: null, now: NOW }),
    ).toBe(false);
  });
});

describe('auto-scan worker batch', () => {
  it('claims due Pages once, isolates failures, and hands new messages to the auto-pilot', async () => {
    const due = [
      { id: 11, business_id: 101, last_scan_attempt_at: null },
      { id: 12, business_id: 102, last_scan_attempt_at: minutesAgo(5) },
      { id: 13, business_id: 103, last_scan_attempt_at: minutesAgo(4) },
    ];
    const claims = [];
    const db = {
      execute: vi.fn(async (sql, params) => {
        if (sql.includes('FROM channels') && sql.includes("scan_mode='auto'")) return [due];
        if (sql.includes('UPDATE channels SET last_scan_attempt_at')) {
          claims.push(params[1]);
          // Page 13 was claimed by another worker between listing and claiming.
          return [{ affectedRows: params[1] === '13' ? 0 : 1 }];
        }
        throw new Error(`unexpected SQL: ${sql}`);
      }),
    };
    const autopilot = vi.fn(async () => ({ outcome: 'sent' }));
    const emitted = [];
    const io = { to: () => ({ emit: (event, payload) => emitted.push([event, payload]) }) };
    const syncChannelImpl = vi.fn(async (dbArg, config, membership, channelId, options) => {
      if (channelId === '12') {
        throw Object.assign(new Error('meta down'), { code: 'META_UNAVAILABLE' });
      }
      options.onConversationUpdated({ businessId: membership.businessId, conversationId: '55' });
      options.onNewInbound({
        businessId: membership.businessId,
        conversationId: '55',
        messageId: '99',
      });
      return { conversations: 1, messages: 1, newMessages: 1, autopilotTriggered: 1 };
    });

    const result = await runAutoScanBatch({
      db,
      config: {},
      io,
      logger: { warn: vi.fn(), error: vi.fn() },
      now: new Date(NOW),
      syncChannelImpl,
      runAutopilotImpl: autopilot,
    });

    expect(claims).toEqual(['11', '12', '13']);
    expect(result).toEqual({
      claimed: 2,
      scanned: 1,
      failed: 1,
      newMessages: 1,
      autopilotTriggered: 1,
    });
    expect(syncChannelImpl).toHaveBeenCalledTimes(2);
    expect(autopilot).toHaveBeenCalledWith(
      expect.objectContaining({ businessId: '101', conversationId: '55', triggerMessageId: '99' }),
    );
    expect(emitted).toEqual([['inbox:updated', { businessId: '101', conversationId: '55' }]]);
  });

  it('scans Pages of open inboxes on the shorter interval, others on the normal one', async () => {
    const lists = [];
    const claims = [];
    const db = {
      execute: vi.fn(async (sql, params) => {
        if (sql.startsWith('SELECT')) {
          lists.push({ scoped: sql.includes('business_id IN'), params });
          return [sql.includes('business_id IN') ? [{ id: 21, business_id: 201 }] : []];
        }
        claims.push(params);
        return [{ affectedRows: 1 }];
      }),
    };
    const rooms = new Map([
      ['inbox:201', new Set(['socket-a'])],
      ['socket-a', new Set(['socket-a'])],
    ]);
    const syncChannelImpl = vi.fn(async () => ({ newMessages: 0, autopilotTriggered: 0 }));
    const result = await runAutoScanBatch({
      db,
      config: {},
      io: { sockets: { adapter: { rooms } } },
      now: new Date(NOW),
      syncChannelImpl,
    });
    const watchedCutoff = new Date(NOW - WATCHED_SCAN_INTERVAL_MS);
    expect(result.scanned).toBe(1);
    expect(lists).toEqual([
      { scoped: true, params: [watchedCutoff, '201', 20] },
      { scoped: false, params: [minutesAgo(1), 20] },
    ]);
    expect(claims).toEqual([['201', '21', watchedCutoff]]);
  });
});
