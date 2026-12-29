import { describe, expect, it } from 'vitest';
import { damagedItems, readReturnNote } from '../src/modules/records/defects.js';
import { createXlsx } from '../src/shared/xlsx.js';
import { readSheet, unzip } from './fixtures/xlsx.js';

describe('Excel files', () => {
  const build = (columns, rows, sheet = 'Test') => createXlsx({ sheet, columns, rows });

  it('keeps phone numbers, Bangla text and shopper-typed formulas as text', async () => {
    const file = await build(
      [{ header: 'Name' }, { header: 'Phone' }, { header: 'Note' }],
      [['নুসরাত জাহান', '01711000111', '=HYPERLINK("http://x.test","a & <b>")']],
    );
    expect(readSheet(file)).toEqual([
      {
        Name: 'নুসরাত জাহান',
        Phone: '01711000111',
        Note: '=HYPERLINK("http://x.test","a & <b>")',
      },
    ]);
    const xml = unzip(file)['xl/worksheets/sheet1.xml'];
    expect(xml).not.toContain('<f>');
    expect(xml).toContain('t="inlineStr"');
  });

  it('writes amounts exactly, dates in Bangladesh time, and leaves empty cells out', async () => {
    const file = await build(
      [{ header: 'Total', type: 'money' }, { header: 'When', type: 'date' }, { header: 'None' }],
      [['9999999999.99', new Date('2026-12-25T18:00:00Z'), null]],
    );
    // 26 Dec 2026, 00:00 in Dhaka is Excel day 46382.
    expect(readSheet(file)).toEqual([{ Total: '9999999999.99', When: '46382' }]);
  });

  it('drops characters that would make the file unreadable', async () => {
    const file = await build(
      [{ header: 'A' }],
      [['a\u0000b\u000bc\ud800d 😀'], ['x'.repeat(40_000)]],
      'Bad/name: [x]? that is far too long for Excel',
    );
    const [first, second] = readSheet(file);
    expect(first.A).toBe('abcd 😀');
    expect(second.A).toHaveLength(32_767);
    const name = /<sheet name="([^"]*)"/.exec(unzip(file)['xl/workbook.xml'])[1];
    expect(name.length).toBeLessThanOrEqual(31);
    expect(name).not.toMatch(/[[\]:*?/\\]/);
  });

  it('names columns past Z and works with no rows', async () => {
    const columns = Array.from({ length: 28 }, (_, i) => ({ header: `C${i}` }));
    const xml = unzip(await build(columns, []))['xl/worksheets/sheet1.xml'];
    expect(xml).toContain('<c r="Z1"');
    expect(xml).toContain('<c r="AB1"');
    expect(xml).toContain('<autoFilter ref="A1:AB1"/>');
  });
});

describe('damaged items', () => {
  const line = (id, product_name, quantity) => ({ id, product_name, quantity });
  const event = (kind, note, returned_units, return_reason = 'damaged') => ({
    kind,
    note,
    returned_units,
    return_reason,
  });
  const summary = (found) => found.map((f) => [f.line?.id ?? null, f.units, f.note]);

  it('reads items and the staff note, with names that contain each other or punctuation', () => {
    const lines = [line(1, 'Shirt', 3), line(2, 'Shirt, blue. Large', 3), line(3, 'Cap', 1)];
    expect(
      readReturnNote('2 × Shirt, blue. Large, 1 × Shirt, 1 × Cap. Torn, 2 × seams', lines),
    ).toEqual({
      items: [
        { name: 'Shirt, blue. Large', units: 2 },
        { name: 'Shirt', units: 1 },
        { name: 'Cap', units: 1 },
      ],
      rest: 'Torn, 2 × seams',
    });
    expect(readReturnNote(null, lines)).toEqual({ items: [], rest: null });
  });

  it('counts only damaged returns, and only what was left when the whole order came back', () => {
    const lines = [line(1, 'Shirt', 3), line(2, 'Cap', 2)];
    const events = [
      event('return', '1 × Shirt. Too small', 1, 'size_or_fit'),
      event('return', '1 × Shirt, 1 × Cap', 2),
      event('status', 'Rest arrived broken', 2),
    ];
    expect(summary(damagedItems(events, lines))).toEqual([
      [1, 1, null],
      [2, 1, null],
      [1, 1, 'Rest arrived broken'],
      [2, 1, 'Rest arrived broken'],
    ]);
  });

  it('spreads units over lines with the same name, and keeps units it cannot name', () => {
    const lines = [line(1, 'Shirt', 1), line(2, 'Shirt', 2)];
    expect(summary(damagedItems([event('return', '3 × Shirt', 3)], lines))).toEqual([
      [1, 1, null],
      [2, 2, null],
    ]);
    const cut = 'A very long name that was cut';
    expect(summary(damagedItems([event('return', cut, 4)], lines))).toEqual([[null, 4, cut]]);
  });

  it('covers returns from before units were stored', () => {
    expect(summary(damagedItems([event('status', null, null)], [line(1, 'Shirt', 2)]))).toEqual([
      [1, 2, null],
    ]);
  });
});
