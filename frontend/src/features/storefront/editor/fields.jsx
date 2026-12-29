import { ArrowDown, ArrowUp, Plus, Search, Trash2, X } from 'lucide-react';
import { useId, useState } from 'react';
import { useResource } from '../../../shared/lib/useResource.js';
import { cn } from '../../../shared/lib/cn.js';
import { Button } from '../../../shared/ui/Button.jsx';
import { Modal } from '../../../shared/ui/Dialog.jsx';
import { Field, Input, Select, Textarea, Toggle } from '../../../shared/ui/form.jsx';
import { UploadButton } from '../ImageUpload.jsx';
import { useDebounced } from '../storeCatalog.js';
import {
  contrastRatio,
  isHexColor,
  listListings,
  listStoreProducts,
  mediaContentUrl,
} from '../storefrontApi.js';
import { LANGUAGE_LABELS, useEditor } from './editorContext.js';
import { moveItem, newId } from './editorModel.js';

/** Translated plain text: one input per enabled language. */
export function CopyField({ label, value, onChange, max, multiline = false, error, hint }) {
  const { locales } = useEditor();
  const copy = value ?? {};
  const several = locales.length > 1;
  return (
    <div className="grid gap-2">
      {locales.map((code) => (
        <Field
          key={code}
          label={several ? `${label} (${LANGUAGE_LABELS[code]})` : label}
          error={error}
          hint={code === locales[0] ? hint : undefined}
          optional
        >
          {(ids) => {
            const props = {
              ...ids,
              lang: code,
              maxLength: max,
              value: copy[code] ?? '',
              onChange: (event) => {
                const next = { ...copy, [code]: event.target.value };
                if (!event.target.value) delete next[code];
                onChange(next);
              },
            };
            return multiline ? <Textarea rows={3} {...props} /> : <Input {...props} />;
          }}
        </Field>
      ))}
    </div>
  );
}

export function TextField({ label, value, onChange, max, error, placeholder, type = 'text' }) {
  return (
    <Field label={label} error={error} optional>
      {(ids) => (
        <Input
          {...ids}
          type={type}
          maxLength={max}
          value={value ?? ''}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value || null)}
        />
      )}
    </Field>
  );
}

export function SelectField({ label, value, onChange, options, error }) {
  return (
    <Field label={label} error={error}>
      {(ids) => (
        <Select {...ids} value={value} onChange={(event) => onChange(event.target.value)}>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

export function ToggleRow({ label, checked, onChange, hint }) {
  return (
    <div className="flex items-start justify-between gap-3 py-1">
      <div className="min-w-0">
        <p className="text-[13px] font-medium">{label}</p>
        {hint && <p className="text-xs text-muted">{hint}</p>}
      </div>
      <Toggle checked={checked} onChange={onChange} label={label} />
    </div>
  );
}

/** A colour with its default from the preset and a live contrast hint against the page. */
export function ColorField({ label, value, fallback, onChange, against, minRatio, error }) {
  const shown = value ?? fallback;
  const ratio = isHexColor(shown) && isHexColor(against) ? contrastRatio(shown, against) : null;
  const weak = ratio !== null && minRatio && ratio < minRatio;
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-[13px] font-bold">
        {label}
      </label>
      <div className="flex items-center gap-2">
        <input
          type="color"
          aria-label={`${label} picker`}
          value={isHexColor(shown) ? shown : '#000000'}
          onChange={(event) => onChange(event.target.value.toLowerCase())}
          className="h-9 w-11 shrink-0 cursor-pointer rounded-ui border border-line bg-surface p-1"
        />
        <Input
          id={id}
          value={shown}
          maxLength={7}
          invalid={Boolean(error) || !isHexColor(shown)}
          onChange={(event) => onChange(event.target.value.trim().toLowerCase())}
        />
        {value !== undefined && value !== fallback && (
          <Button variant="ghost" size="xs" onClick={() => onChange(undefined)}>
            Default
          </Button>
        )}
      </div>
      {(error || ratio !== null) && (
        <span className={cn('text-xs', error || weak ? 'text-danger' : 'text-muted')}>
          {error || `Contrast ${ratio.toFixed(2)}:1${minRatio ? `, needs ${minRatio}:1` : ''}`}
        </span>
      )}
    </div>
  );
}

/** Generic editable list with add, remove and keyboard-accessible reordering. */
export function ListEditor({ label, items, onChange, max, render, create, itemLabel }) {
  return (
    <fieldset className="grid gap-3">
      <legend className="mb-1 text-[13px] font-bold">
        {label}{' '}
        <span className="font-normal text-muted">
          ({items.length}/{max})
        </span>
      </legend>
      {items.map((item, index) => (
        <div key={item.id ?? index} className="rounded-ui border border-line p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="truncate text-xs font-medium text-muted">
              {itemLabel(item, index)}
            </span>
            <div className="flex shrink-0 items-center">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Move ${itemLabel(item, index)} up`}
                disabled={index === 0}
                onClick={() => onChange(moveItem(items, index, index - 1))}
              >
                <ArrowUp aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Move ${itemLabel(item, index)} down`}
                disabled={index === items.length - 1}
                onClick={() => onChange(moveItem(items, index, index + 1))}
              >
                <ArrowDown aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Remove ${itemLabel(item, index)}`}
                onClick={() => onChange(items.filter((_, i) => i !== index))}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            </div>
          </div>
          <div className="grid gap-3">
            {render(
              item,
              (next) => onChange(items.map((it, i) => (i === index ? next : it))),
              index,
            )}
          </div>
        </div>
      ))}
      {items.length < max && (
        <Button
          size="sm"
          onClick={() => onChange([...items, { id: newId(), ...create() }])}
          className="justify-self-start"
        >
          <Plus aria-hidden="true" />
          Add
        </Button>
      )}
    </fieldset>
  );
}

const INFO_PAGES = [
  { value: 'shipping', label: 'Shipping policy' },
  { value: 'returns', label: 'Returns policy' },
  { value: 'privacy', label: 'Privacy policy' },
  { value: 'contact', label: 'Contact' },
  { value: 'track', label: 'Track an order' },
];

const TARGET_TYPES = [
  { value: 'home', label: 'Home page' },
  { value: 'catalog', label: 'All products' },
  { value: 'category', label: 'A category' },
  { value: 'collection', label: 'A collection' },
  { value: 'product', label: 'A product' },
  { value: 'info', label: 'Store information page' },
  { value: 'url', label: 'Another website (https)' },
];

function defaultTarget(type, catalog) {
  switch (type) {
    case 'category':
      return { type, category: catalog.categories[0] ?? '' };
    case 'collection':
      return { type, collectionId: catalog.collections[0]?.id ?? '' };
    case 'info':
      return { type, page: 'shipping' };
    case 'url':
      return { type, href: 'https://' };
    default:
      return { type };
  }
}

/** Where a link goes. Products are picked from the catalog by ID; nothing is copied. */
export function TargetField({ label = 'Link to', value, onChange, error }) {
  const { catalog, labels } = useEditor();
  const [picking, setPicking] = useState(false);
  const type = value?.type === 'listing' ? 'product' : (value?.type ?? 'catalog');
  const productKey =
    value?.type === 'product'
      ? `product:${value.productId}`
      : value?.type === 'listing'
        ? `listing:${value.listingId}`
        : null;
  return (
    <div className="grid gap-2">
      <SelectField
        label={label}
        value={type}
        options={TARGET_TYPES}
        onChange={(next) =>
          next === 'product' ? setPicking(true) : onChange(defaultTarget(next, catalog))
        }
        error={error}
      />
      {type === 'category' && (
        <SelectField
          label="Category"
          value={value.category}
          options={(catalog.categories.includes(value.category) || !value.category
            ? catalog.categories
            : [value.category, ...catalog.categories]
          ).map((c) => ({ value: c, label: c }))}
          onChange={(category) => onChange({ type, category })}
        />
      )}
      {type === 'collection' && (
        <SelectField
          label="Collection"
          value={value.collectionId}
          options={[
            { value: '', label: 'Choose a collection' },
            ...catalog.collections.map((c) => ({
              value: c.id,
              label: c.visible ? c.name : `${c.name} (hidden)`,
            })),
          ]}
          onChange={(collectionId) => onChange({ type, collectionId })}
        />
      )}
      {type === 'info' && (
        <SelectField
          label="Page"
          value={value.page}
          options={INFO_PAGES}
          onChange={(page) => onChange({ type, page })}
        />
      )}
      {type === 'url' && (
        <TextField
          label="Address"
          value={value.href}
          max={300}
          type="url"
          onChange={(href) => onChange({ type, href: href ?? '' })}
        />
      )}
      {type === 'product' && (
        <div className="flex items-center justify-between gap-2 rounded-ui bg-surface-2 px-3 py-2 text-[13px]">
          <span className="truncate">{labels[productKey] ?? 'Choose a product'}</span>
          <Button size="xs" onClick={() => setPicking(true)}>
            Change
          </Button>
        </div>
      )}
      <ProductPicker
        open={picking}
        single
        selected={productKey ? [productKey] : []}
        onClose={() => setPicking(false)}
        onDone={(keys) => {
          const [key] = keys;
          if (key) {
            const [kind, id] = key.split(':');
            onChange(
              kind === 'product'
                ? { type: 'product', productId: id }
                : { type: 'listing', listingId: id },
            );
          }
          setPicking(false);
        }}
      />
    </div>
  );
}

/** Pick store products and shared items by ID (search both lists). */
export function ProductPicker({ open, onClose, onDone, selected, single = false, max = 24 }) {
  const { businessId, addLabels } = useEditor();
  const [search, setSearch] = useState('');
  const [chosen, setChosen] = useState(selected);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setChosen(selected);
  }
  const term = useDebounced(search, 250);
  const own = useResource(open ? `picker:own:${businessId}:${term}` : null, (signal) =>
    listStoreProducts(businessId, { search: term }, signal),
  );
  const shared = useResource(open ? `picker:shared:${businessId}:${term}` : null, (signal) =>
    listListings(businessId, { search: term, state: 'active' }, signal),
  );
  const rows = [
    ...(own.data?.items ?? []).map((p) => ({
      key: `product:${p.id}`,
      name: p.name,
      note: p.status !== 'active' ? 'Not active' : p.visible ? 'In store' : 'Hidden from store',
      disabled: p.status === 'archived',
    })),
    ...(shared.data?.items ?? []).map((l) => ({
      key: `listing:${l.id}`,
      name: l.name,
      note: `Shared from ${l.stockOwner?.name ?? 'another business'}${l.published ? '' : ', not published'}`,
      disabled: false,
    })),
  ];
  const names = Object.fromEntries(rows.map((r) => [r.key, r.name]));
  const toggle = (key) =>
    setChosen((current) =>
      single
        ? [key]
        : current.includes(key)
          ? current.filter((k) => k !== key)
          : current.length < max
            ? [...current, key]
            : current,
    );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={single ? 'Choose a product' : 'Choose products'}
      desc="Prices, stock and visibility always come from the catalog."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            onClick={() => {
              addLabels(names);
              onDone(chosen);
            }}
          >
            {single ? 'Use product' : `Use ${chosen.length} products`}
          </Button>
        </>
      }
    >
      <div className="relative mb-3">
        <Search
          className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-subtle"
          aria-hidden="true"
        />
        <Input
          type="search"
          value={search}
          aria-label="Search products"
          placeholder="Search products"
          className="pl-8"
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>
      <ul className="grid max-h-80 gap-1 overflow-y-auto" aria-busy={own.status === 'loading'}>
        {rows.map((row) => {
          const isChosen = chosen.includes(row.key);
          return (
            <li key={row.key}>
              <label
                className={cn(
                  'flex min-h-11 cursor-pointer items-center gap-3 rounded-ui px-3 py-2 hover:bg-surface-2',
                  row.disabled && 'cursor-not-allowed opacity-50',
                )}
              >
                <input
                  type={single ? 'radio' : 'checkbox'}
                  name="product-picker"
                  checked={isChosen}
                  disabled={row.disabled}
                  onChange={() => toggle(row.key)}
                  className="size-4 accent-[var(--c-primary)]"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium">{row.name}</span>
                  <span className="block text-xs text-muted">{row.note}</span>
                </span>
              </label>
            </li>
          );
        })}
        {own.status === 'ready' && shared.status !== 'loading' && rows.length === 0 && (
          <li className="px-3 py-6 text-center text-[13px] text-muted">No products match.</li>
        )}
      </ul>
    </Modal>
  );
}

const FOCUS_LABELS = {
  center: 'Centre',
  top: 'Top',
  bottom: 'Bottom',
  left: 'Left',
  right: 'Right',
};

function Thumb({ mediaId, label }) {
  const { businessId } = useEditor();
  return (
    <img
      src={mediaContentUrl(businessId, mediaId)}
      alt={label}
      className="size-14 shrink-0 rounded-ui border border-line object-cover"
    />
  );
}

/** One uploaded image: desktop and optional mobile crop, alt text and focal point. */
export function ImageField({ label, value, onChange, error, withAlt = true }) {
  const { businessId, options } = useEditor();
  const [problem, setProblem] = useState('');
  const set = (patch) =>
    onChange({ mediaId: null, mobileMediaId: null, alt: {}, focus: 'center', ...value, ...patch });
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1 text-[13px] font-bold">{label}</legend>
      {value?.mediaId ? (
        <div className="flex items-center gap-3">
          <Thumb mediaId={value.mediaId} label="Desktop image" />
          {value.mobileMediaId && <Thumb mediaId={value.mobileMediaId} label="Mobile image" />}
          <div className="flex flex-wrap gap-1">
            <UploadButton
              businessId={businessId}
              label="Replace"
              onUploaded={(media) => set({ mediaId: media.id })}
              onError={setProblem}
            />
            <UploadButton
              businessId={businessId}
              label={value.mobileMediaId ? 'Replace mobile' : 'Add mobile crop'}
              onUploaded={(media) => set({ mobileMediaId: media.id })}
              onError={setProblem}
            />
            {value.mobileMediaId && (
              <Button variant="ghost" size="sm" onClick={() => set({ mobileMediaId: null })}>
                <X aria-hidden="true" />
                Mobile
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => onChange(null)}>
              <Trash2 aria-hidden="true" />
              Remove
            </Button>
          </div>
        </div>
      ) : (
        <UploadButton
          businessId={businessId}
          label="Upload image"
          onUploaded={(media) => set({ mediaId: media.id })}
          onError={setProblem}
        />
      )}
      {(problem || error) && <p className="text-xs text-danger">{problem || error}</p>}
      {value?.mediaId && (
        <>
          {withAlt && (
            <CopyField
              label="Alt text"
              hint="Describe the photo for screen readers. Leave empty if it is decorative."
              value={value.alt}
              max={160}
              onChange={(alt) => set({ alt })}
            />
          )}
          <SelectField
            label="Keep in view when cropped"
            value={value.focus ?? 'center'}
            options={options.focusPoints.map((f) => ({ value: f, label: FOCUS_LABELS[f] ?? f }))}
            onChange={(focus) => set({ focus })}
          />
        </>
      )}
    </fieldset>
  );
}

/** Just a media ID (logo, favicon). */
export function MediaIdField({ label, value, onChange, hint }) {
  const { businessId } = useEditor();
  const [problem, setProblem] = useState('');
  return (
    <div className="grid gap-2">
      <p className="text-[13px] font-bold">{label}</p>
      <div className="flex items-center gap-3">
        {value && <Thumb mediaId={value} label={label} />}
        <UploadButton
          businessId={businessId}
          label={value ? 'Replace' : 'Upload'}
          onUploaded={(media) => onChange(media.id)}
          onError={setProblem}
        />
        {value && (
          <Button variant="ghost" size="sm" onClick={() => onChange(null)}>
            Use store setting
          </Button>
        )}
      </div>
      {(problem || hint) && (
        <p className={cn('text-xs', problem ? 'text-danger' : 'text-muted')}>{problem || hint}</p>
      )}
    </div>
  );
}
