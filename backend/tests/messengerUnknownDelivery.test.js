import { describe, expect, it, vi } from 'vitest';
import {
  acknowledgeUnknownDelivery,
  hasUnknownDelivery,
  reconcileOutboundMessage,
} from '../src/modules/messenger/messenger.repository.js';
import { listConversations } from '../src/modules/messenger/messenger.service.js';

const SENT = new Date('2026-12-29T12:00:00.000Z');

function fakeConn(candidate) {
  const updates = [];
  return {
    updates,
    execute: vi.fn(async (sql, params) => {
      if (sql.includes('SELECT id FROM messages')) {
        const [, , text, from, to] = params;
        const matches =
          candidate &&
          candidate.text === text &&
          candidate.sentAt >= from &&
          candidate.sentAt <= to;
        return [matches ? [{ id: candidate.id }] : []];
      }
      if (sql.includes('UPDATE messages')) {
        updates.push({ sql, params });
        return [{ affectedRows: 1 }];
      }
      throw new Error(`unexpected SQL: ${sql}`);
    }),
  };
}

describe('unknown-delivery reconciliation', () => {
  it('merges Meta’s copy into the unconfirmed local reply instead of duplicating it', async () => {
    const conn = fakeConn({ id: 42, text: 'Dam 1250 taka', sentAt: new Date(SENT - 5 * 60_000) });
    const id = await reconcileOutboundMessage(conn, '101', '55', {
      externalId: 'meta-1',
      text: 'Dam 1250 taka',
      sentAt: SENT,
    });
    expect(id).toBe('42');
    expect(conn.updates).toHaveLength(1);
    expect(conn.updates[0].sql).toContain("delivery_status='accepted'");
    expect(conn.updates[0].params).toEqual(['meta-1', SENT, '101', '55', 42]);
  });

  it('never merges a different text or a message outside the time window', async () => {
    const differentText = fakeConn({ id: 42, text: 'Other reply', sentAt: SENT });
    await expect(
      reconcileOutboundMessage(differentText, '101', '55', {
        externalId: 'meta-1',
        text: 'Dam 1250 taka',
        sentAt: SENT,
      }),
    ).resolves.toBeNull();
    expect(differentText.updates).toHaveLength(0);

    const tooOld = fakeConn({
      id: 42,
      text: 'Dam 1250 taka',
      sentAt: new Date(SENT - 30 * 60_000),
    });
    await expect(
      reconcileOutboundMessage(tooOld, '101', '55', {
        externalId: 'meta-1',
        text: 'Dam 1250 taka',
        sentAt: SENT,
      }),
    ).resolves.toBeNull();
    expect(tooOld.updates).toHaveLength(0);
  });

  it('acknowledgement stamps only unreviewed unknown replies in the tenant conversation', async () => {
    const conn = {
      execute: vi.fn(async () => [{ affectedRows: 2 }]),
    };
    await expect(acknowledgeUnknownDelivery(conn, '101', '55', '7')).resolves.toBe(2);
    const [sql, params] = conn.execute.mock.calls[0];
    expect(sql).toContain('unknown_reviewed_at=clock_timestamp()');
    expect(sql).toContain('unknown_reviewed_at IS NULL');
    expect(params).toEqual(['7', '101', '55']);
  });
});

describe('unknown-delivery flag mapping', () => {
  // The EXISTS flag may arrive as '0'/'1' or 0/1 depending on the driver path;
  // Boolean('0') is true, which kept the warning on forever even after acknowledgement.
  it.each([
    ['0', false],
    ['1', true],
    [0, false],
    [1, true],
  ])('maps has_unknown_delivery %s to %s', async (value, expected) => {
    const db = {
      execute: vi.fn(async () => [
        [
          {
            id: 55,
            status: 'open',
            contact_name: 'Customer',
            unread_count: '0',
            has_unknown_delivery: value,
            unknown_delivery_text: expected ? 'Check me' : null,
            unknown_delivery_at: null,
            last_message_at: null,
            latest_text: '',
            latest_direction: 'inbound',
            page_name: 'Page',
            autopilot_last: null,
          },
        ],
      ]),
    };
    const result = await listConversations(db, { businessId: '101' }, { status: 'all' });
    expect(result.conversations[0].hasUnknownDelivery).toBe(expected);
  });

  it('hasUnknownDelivery parses the EXISTS string', async () => {
    const conn = { execute: vi.fn(async () => [[{ has_unknown: '0' }]]) };
    await expect(hasUnknownDelivery(conn, '101', '55')).resolves.toBe(false);
    conn.execute.mockResolvedValueOnce([[{ has_unknown: '1' }]]);
    await expect(hasUnknownDelivery(conn, '101', '55')).resolves.toBe(true);
  });
});
