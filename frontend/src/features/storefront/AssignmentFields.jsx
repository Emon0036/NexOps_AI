import { checkboxClass } from './storeCatalog.js';

function CheckList({ legend, empty, items, selected, onChange }) {
  const toggle = (id, on) =>
    onChange(on ? [...selected, id] : selected.filter((value) => value !== id));
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-1 text-[13px] font-bold">{legend}</legend>
      {items.length === 0 ? (
        <p className="text-xs text-muted">{empty}</p>
      ) : (
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {items.map((item) => (
            <label key={item.id} className="flex min-h-8 items-center gap-2 text-[13px]">
              <input
                type="checkbox"
                className={checkboxClass}
                checked={selected.includes(item.id)}
                onChange={(e) => toggle(item.id, e.target.checked)}
              />
              <span>{item.label}</span>
              {item.note && <span className="text-xs text-muted">{item.note}</span>}
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}

/**
 * Collections and Page promotion for one item (or a bulk selection). A product with no Page is
 * sold on the website only; a Page may promote any category.
 */
export function AssignmentFields({ catalog, collectionIds, pageLinkIds, onChange }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <CheckList
        legend="Collections"
        empty="No collections yet. Create them on the Collections tab."
        items={catalog.collections.map((c) => ({
          id: c.id,
          label: c.name,
          note: c.visible ? null : 'hidden',
        }))}
        selected={collectionIds}
        onChange={(next) => onChange({ collectionIds: next, pageLinkIds })}
      />
      <CheckList
        legend="Promote on Facebook Pages"
        empty="No Pages are connected. Without a Page the item is sold on the website only."
        items={catalog.links.map((l) => ({
          id: l.id,
          label: l.pageName,
          note: l.state === 'active' ? null : 'needs checking',
        }))}
        selected={pageLinkIds}
        onChange={(next) => onChange({ collectionIds, pageLinkIds: next })}
      />
    </div>
  );
}
