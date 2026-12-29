/**
 * Which items came back damaged. A return event on the order timeline stores its reason and its
 * total units, and names the items in its note ("2 × Blue Shirt, 1 × Cap. staff note"), written by
 * applyReturn. This reads that text back against the order's own lines, so every return ever
 * recorded is covered.
 */

const quantityOf = (line) => Number(line.quantity);

/**
 * Reads the item list at the start of a return note.
 * @param {string | null} note
 * @param {{ id: unknown, product_name: string }[]} lines
 * @returns {{ items: { name: string, units: number }[], rest: string | null }}
 */
export function readReturnNote(note, lines) {
  const names = [...new Set(lines.map((l) => l.product_name))].sort((a, b) => b.length - a.length);
  const items = [];
  let rest = note ?? '';
  for (;;) {
    const count = /^(\d+) × /.exec(rest);
    const after = count && rest.slice(count[0].length);
    // The longest name first, so "Shirt XL" is never read as "Shirt". A real name is followed by
    // the next item, the staff note or the end.
    const name = names.find(
      (n) => after?.startsWith(n) && /^(?:, \d+ × |\. |$)/.test(after.slice(n.length)),
    );
    if (!name) break;
    items.push({ name, units: Number(count[1]) });
    const tail = after.slice(name.length);
    rest = tail.replace(/^(?:, |\. )/, '');
    if (!tail.startsWith(', ')) break;
  }
  return { items, rest: rest || null };
}

/** Spreads `units` of one product name over the order's lines of that name that still have some. */
function take(lines, left, name, units) {
  const taken = [];
  for (const line of lines) {
    if (units <= 0) break;
    if (line.product_name !== name) continue;
    const n = Math.min(units, left.get(line));
    if (n <= 0) continue;
    left.set(line, left.get(line) - n);
    units -= n;
    taken.push({ line, units: n });
  }
  return taken;
}

/**
 * Damaged items of one order, from its return events (oldest first) and its lines.
 * @returns {{ event: object, line: object | null, units: number, note: string | null }[]}
 *   `line` is null for units whose item could not be told (a very long, shortened note).
 */
export function damagedItems(events, lines) {
  const left = new Map(lines.map((line) => [line, quantityOf(line)]));
  const found = [];
  for (const event of events) {
    let taken;
    let note = event.note;
    let unknown = 0;
    if (event.kind === 'return') {
      const read = readReturnNote(event.note, lines);
      note = read.rest;
      taken = read.items.flatMap(({ name, units }) => take(lines, left, name, units));
      const known = taken.reduce((n, t) => n + t.units, 0);
      unknown = Math.max(0, Number(event.returned_units ?? 0) - known);
    } else {
      // The whole order came back: everything that had not been returned before.
      taken = lines.map((line) => ({ line, units: left.get(line) })).filter((t) => t.units > 0);
      for (const { line } of taken) left.set(line, 0);
    }
    if (event.return_reason !== 'damaged') continue;
    for (const { line, units } of taken) found.push({ event, line, units, note });
    if (unknown > 0) found.push({ event, line: null, units: unknown, note });
  }
  return found;
}
