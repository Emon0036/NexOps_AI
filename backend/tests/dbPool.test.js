import { describe, expect, it } from 'vitest';
import { PgConnection, transactionControlKind } from '../src/db/pool.js';

// The adapter wraps each in-transaction statement in its own savepoint so a caught
// error does not poison the transaction (MySQL semantics). Explicit caller
// transaction control must pass through unwrapped: RELEASE of the adapter savepoint
// destroys any caller savepoint created inside it (external.worker's
// `SAVEPOINT import_order` … `ROLLBACK TO SAVEPOINT import_order`).

function fakeConnection({ failOn } = {}) {
  const queries = [];
  const client = {
    async query(textOrConfig) {
      const text = typeof textOrConfig === 'string' ? textOrConfig : textOrConfig.text;
      queries.push(text);
      if (failOn && text.includes(failOn)) {
        throw Object.assign(new Error('duplicate key value violates unique constraint'), {
          code: '23505',
          detail: 'Key (email)=(person@example.test) already exists.',
        });
      }
      const command = text.trimStart().split(/\s+/)[0].toUpperCase();
      return { rows: [], rowCount: 0, command, fields: [] };
    },
    release() {},
  };
  return { conn: new PgConnection(client), queries };
}

describe('transactionControlKind', () => {
  it('classifies explicit transaction control, comments and case included', () => {
    expect(transactionControlKind('SAVEPOINT import_order')).toBe('savepoint');
    expect(transactionControlKind('  rollback to savepoint import_order')).toBe('savepoint');
    expect(transactionControlKind('ROLLBACK TO import_order')).toBe('savepoint');
    expect(transactionControlKind('RELEASE SAVEPOINT import_order')).toBe('savepoint');
    expect(transactionControlKind('/* import */ SAVEPOINT import_order')).toBe('savepoint');
    expect(transactionControlKind('-- import\nSAVEPOINT import_order')).toBe('savepoint');
    expect(transactionControlKind('BEGIN')).toBe('begin');
    expect(transactionControlKind('START TRANSACTION')).toBe('begin');
    expect(transactionControlKind('COMMIT')).toBe('end');
    expect(transactionControlKind('ROLLBACK')).toBe('end');
  });

  it('leaves ordinary statements alone', () => {
    expect(transactionControlKind('SELECT * FROM t WHERE note = ?')).toBeNull();
    expect(transactionControlKind("INSERT INTO t (state) VALUES ('commit')")).toBeNull();
    expect(transactionControlKind('UPDATE t SET released = TRUE')).toBeNull();
    expect(transactionControlKind('WITH x AS (SELECT 1) SELECT * FROM x')).toBeNull();
  });
});

describe('PgConnection savepoint wrapping', () => {
  it('never wraps caller SAVEPOINT / ROLLBACK TO, but still wraps normal statements', async () => {
    const { conn, queries } = fakeConnection();
    await conn.beginTransaction();
    await conn.query('SAVEPOINT import_order');
    await conn.execute('UPDATE external_events SET state = ? WHERE id = ?', ['queued', 1]);
    await conn.query('ROLLBACK TO SAVEPOINT import_order');
    await conn.commit();

    expect(queries[0]).toBe('BEGIN');
    expect(queries[1]).toBe('SAVEPOINT import_order');
    // The normal statement runs under exactly one adapter savepoint, released after.
    expect(queries[2]).toMatch(/^SAVEPOINT sp_\d+$/);
    expect(queries[3]).toContain('UPDATE external_events');
    expect(queries[4]).toBe(`RELEASE SAVEPOINT ${queries[2].split(' ')[1]}`);
    expect(queries[5]).toBe('ROLLBACK TO SAVEPOINT import_order');
    expect(queries[6]).toBe('COMMIT');
    expect(queries).toHaveLength(7);
  });

  it('rolls back to the adapter savepoint on error so the transaction survives', async () => {
    const { conn, queries } = fakeConnection({ failOn: 'INSERT INTO users' });
    await conn.beginTransaction();
    await expect(
      conn.execute('INSERT INTO users (email) VALUES (?)', ['person@example.test']),
    ).rejects.toMatchObject({ code: 'ER_DUP_ENTRY', sqlState: '23505' });

    const sp = queries[1].split(' ')[1];
    expect(queries).toEqual([
      'BEGIN',
      `SAVEPOINT ${sp}`,
      'INSERT INTO users (email) VALUES ($1)',
      `ROLLBACK TO SAVEPOINT ${sp}`,
      `RELEASE SAVEPOINT ${sp}`,
    ]);
  });

  it('does not wrap manual BEGIN/COMMIT and keeps the transaction flag in sync', async () => {
    const { conn, queries } = fakeConnection();
    await conn.query('BEGIN');
    await conn.execute('SELECT 1');
    await conn.query('COMMIT');
    await conn.execute('SELECT 2');

    expect(queries[0]).toBe('BEGIN');
    expect(queries[1]).toMatch(/^SAVEPOINT sp_\d+$/);
    expect(queries[4]).toBe('COMMIT');
    // After COMMIT the connection is out of transaction: no savepoint wrapping.
    expect(queries.at(-1)).toBe('SELECT 2');
    expect(conn.inTransaction).toBe(false);
  });
});
