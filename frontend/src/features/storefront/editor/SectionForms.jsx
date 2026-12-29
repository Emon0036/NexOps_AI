import { useState } from 'react';
import { Button } from '../../../shared/ui/Button.jsx';
import { Field, Input } from '../../../shared/ui/form.jsx';
import { useEditor } from './editorContext.js';
import { moveItem } from './editorModel.js';
import {
  CopyField,
  ImageField,
  ListEditor,
  ProductPicker,
  SelectField,
  TargetField,
  ToggleRow,
} from './fields.jsx';

/**
 * Settings for one home section. `value` is the section, `onChange` receives the whole updated
 * section, `err(path)` returns a server message for a path inside the section.
 */

const text = (copy, fallback) => copy?.en || copy?.bn || fallback;

function CtaFields({ value, onChange, err }) {
  return (
    <div className="grid gap-3 rounded-ui bg-surface-2 p-3">
      <ToggleRow
        label="Button"
        checked={Boolean(value)}
        onChange={(on) =>
          onChange(on ? { label: { en: 'Shop now' }, target: { type: 'catalog' } } : null)
        }
      />
      {value && (
        <>
          <CopyField
            label="Button text"
            value={value.label}
            max={40}
            error={err(['label'])}
            onChange={(label) => onChange({ ...value, label })}
          />
          <TargetField
            value={value.target}
            error={err(['target'])}
            onChange={(target) => onChange({ ...value, target })}
          />
        </>
      )}
    </div>
  );
}

function HeroForm({ value, onChange, err }) {
  return (
    <ListEditor
      label="Slides"
      items={value.slides}
      max={5}
      itemLabel={(slide, i) => text(slide.title, `Slide ${i + 1}`)}
      create={() => ({ title: {}, body: {}, cta: null, image: null })}
      onChange={(slides) => onChange({ ...value, slides })}
      render={(slide, set, i) => (
        <>
          <CopyField
            label="Headline"
            hint={i === 0 ? 'Empty uses the hero title from Store settings.' : undefined}
            value={slide.title}
            max={120}
            error={err(['slides', i, 'title'])}
            onChange={(title) => set({ ...slide, title })}
          />
          <CopyField
            label="Text"
            multiline
            value={slide.body}
            max={300}
            error={err(['slides', i, 'body'])}
            onChange={(body) => set({ ...slide, body })}
          />
          <CtaFields
            value={slide.cta}
            err={(p) => err(['slides', i, 'cta', ...p])}
            onChange={(cta) => set({ ...slide, cta })}
          />
          <ImageField
            label="Photo"
            value={slide.image}
            error={err(['slides', i, 'image'])}
            onChange={(image) => set({ ...slide, image })}
          />
        </>
      )}
    />
  );
}

function TileSource({ value, onChange }) {
  const { catalog } = useEditor();
  return (
    <>
      <SelectField
        label="Shows"
        value={value.type}
        options={[
          { value: 'category', label: 'A category' },
          { value: 'collection', label: 'A collection' },
        ]}
        onChange={(type) =>
          onChange(
            type === 'category'
              ? { type, category: catalog.categories[0] ?? '' }
              : { type, collectionId: catalog.collections[0]?.id ?? '' },
          )
        }
      />
      {value.type === 'category' ? (
        <SelectField
          label="Category"
          value={value.category}
          options={catalog.categories.map((c) => ({ value: c, label: c }))}
          onChange={(category) => onChange({ type: 'category', category })}
        />
      ) : (
        <SelectField
          label="Collection"
          value={value.collectionId}
          options={catalog.collections.map((c) => ({ value: c.id, label: c.name }))}
          onChange={(collectionId) => onChange({ type: 'collection', collectionId })}
        />
      )}
    </>
  );
}

function CategoryTilesForm({ value, onChange, err }) {
  const { catalog } = useEditor();
  return (
    <>
      <CopyField
        label="Heading"
        value={value.title}
        max={80}
        onChange={(title) => onChange({ ...value, title })}
      />
      {value.tiles.length === 0 && (
        <p className="text-xs text-muted">
          No tiles yet, so every category is listed automatically ({catalog.categories.length}).
        </p>
      )}
      <ListEditor
        label="Tiles"
        items={value.tiles}
        max={12}
        itemLabel={(tile, i) =>
          text(
            tile.label,
            tile.source.type === 'category'
              ? tile.source.category
              : (catalog.collections.find((c) => c.id === tile.source.collectionId)?.name ??
                  `Tile ${i + 1}`),
          )
        }
        create={() =>
          catalog.collections[0]
            ? {
                label: {},
                source: { type: 'collection', collectionId: catalog.collections[0].id },
                image: null,
              }
            : {
                label: {},
                source: { type: 'category', category: catalog.categories[0] ?? 'All' },
                image: null,
              }
        }
        onChange={(tiles) => onChange({ ...value, tiles })}
        render={(tile, set, i) => (
          <>
            <TileSource value={tile.source} onChange={(source) => set({ ...tile, source })} />
            <CopyField
              label="Label"
              hint="Empty uses the category or collection name."
              value={tile.label}
              max={60}
              onChange={(label) => set({ ...tile, label })}
            />
            <ImageField
              label="Photo"
              value={tile.image}
              error={err(['tiles', i, 'image'])}
              onChange={(image) => set({ ...tile, image })}
            />
          </>
        )}
      />
    </>
  );
}

const SOURCE_OPTIONS = [
  { value: 'latest', label: 'Newest items' },
  { value: 'products', label: 'Products I pick' },
  { value: 'collection', label: 'A collection' },
  { value: 'brand', label: 'A brand' },
  { value: 'page', label: 'Items a Facebook Page promotes' },
];

function ProductCollectionForm({ value, onChange, err }) {
  const { catalog, labels } = useEditor();
  const [picking, setPicking] = useState(false);
  const source = value.source;
  const keys = source.type === 'products' ? source.items.map((i) => `${i.kind}:${i.id}`) : [];
  const setSource = (next) => onChange({ ...value, source: next });

  function changeType(type) {
    if (type === 'products') setPicking(true);
    else if (type === 'collection')
      setSource({ type, collectionId: catalog.collections[0]?.id ?? '' });
    else if (type === 'brand') setSource({ type, brand: catalog.brands[0] ?? '' });
    else if (type === 'page') setSource({ type, pageLinkId: catalog.pages[0]?.id ?? '' });
    else setSource({ type });
  }

  return (
    <>
      <CopyField
        label="Heading"
        value={value.title}
        max={80}
        onChange={(title) => onChange({ ...value, title })}
      />
      <SelectField
        label="Products from"
        value={source.type}
        options={SOURCE_OPTIONS}
        error={err(['source'])}
        onChange={changeType}
      />
      {source.type === 'latest' && (
        <p className="text-xs text-muted">
          Shoppers who arrive from a Page’s share link see that Page’s items here.
        </p>
      )}
      {source.type === 'collection' && (
        <SelectField
          label="Collection"
          value={source.collectionId}
          options={[
            { value: '', label: 'Choose a collection' },
            ...catalog.collections.map((c) => ({
              value: c.id,
              label: c.visible ? c.name : `${c.name} (hidden)`,
            })),
          ]}
          error={err(['source', 'collectionId'])}
          onChange={(collectionId) => setSource({ type: 'collection', collectionId })}
        />
      )}
      {source.type === 'brand' &&
        (catalog.brands.length ? (
          <SelectField
            label="Brand"
            value={source.brand}
            options={catalog.brands.map((b) => ({ value: b, label: b }))}
            onChange={(brand) => setSource({ type: 'brand', brand })}
          />
        ) : (
          <p className="text-xs text-muted">Add a brand to products first (Products tab).</p>
        ))}
      {source.type === 'page' &&
        (catalog.pages.length ? (
          <SelectField
            label="Facebook Page"
            value={source.pageLinkId}
            options={catalog.pages.map((p) => ({
              value: p.id,
              label: p.effective ? p.name : `${p.name} (check needed)`,
            }))}
            error={err(['source', 'pageLinkId'])}
            onChange={(pageLinkId) => setSource({ type: 'page', pageLinkId })}
          />
        ) : (
          <p className="text-xs text-muted">Link a Facebook Page first (Pages tab).</p>
        ))}
      {source.type === 'products' && (
        <div className="grid gap-2">
          <ol className="grid gap-1">
            {source.items.map((item, i) => {
              const key = `${item.kind}:${item.id}`;
              return (
                <li
                  key={key}
                  className="flex items-center justify-between gap-2 rounded-ui bg-surface-2 px-3 py-1.5 text-[13px]"
                >
                  <span className="min-w-0 truncate">
                    {labels[key] ?? `Item ${item.id}`}
                    {err(['source', 'items', i]) && (
                      <span className="block text-xs text-danger">
                        {err(['source', 'items', i])}
                      </span>
                    )}
                  </span>
                  <span className="flex shrink-0">
                    <Button
                      variant="ghost"
                      size="xs"
                      aria-label={`Move ${labels[key] ?? 'item'} up`}
                      disabled={i === 0}
                      onClick={() =>
                        setSource({ ...source, items: moveItem(source.items, i, i - 1) })
                      }
                    >
                      ↑
                    </Button>
                    <Button
                      variant="ghost"
                      size="xs"
                      aria-label={`Remove ${labels[key] ?? 'item'}`}
                      onClick={() =>
                        source.items.length > 1 &&
                        setSource({ ...source, items: source.items.filter((_, j) => j !== i) })
                      }
                      disabled={source.items.length === 1}
                    >
                      ✕
                    </Button>
                  </span>
                </li>
              );
            })}
          </ol>
          <Button size="sm" className="justify-self-start" onClick={() => setPicking(true)}>
            Choose products
          </Button>
        </div>
      )}
      <Field label="Most items shown" hint="Between 2 and 24.">
        {(ids) => (
          <Input
            {...ids}
            type="number"
            min={2}
            max={24}
            value={value.limit}
            onChange={(event) => {
              const n = Math.round(Number(event.target.value));
              if (Number.isFinite(n)) onChange({ ...value, limit: Math.min(24, Math.max(2, n)) });
            }}
          />
        )}
      </Field>
      <ProductPicker
        open={picking}
        selected={keys}
        onClose={() => setPicking(false)}
        onDone={(chosen) => {
          setPicking(false);
          if (!chosen.length) return;
          setSource({
            type: 'products',
            items: chosen.map((key) => {
              const [kind, id] = key.split(':');
              return { kind, id };
            }),
          });
        }}
      />
    </>
  );
}

function PromoForm({ value, onChange, err }) {
  return (
    <>
      <CopyField
        label="Headline"
        value={value.title}
        max={120}
        error={err(['title'])}
        onChange={(title) => onChange({ ...value, title })}
      />
      <CopyField
        label="Text"
        multiline
        value={value.body}
        max={300}
        onChange={(body) => onChange({ ...value, body })}
      />
      <SelectField
        label="Background"
        value={value.tone}
        options={[
          { value: 'soft', label: 'Soft paper' },
          { value: 'accent', label: 'Accent colour' },
        ]}
        onChange={(tone) => onChange({ ...value, tone })}
      />
      <CtaFields
        value={value.cta}
        err={(p) => err(['cta', ...p])}
        onChange={(cta) => onChange({ ...value, cta })}
      />
      <ImageField
        label="Photo"
        value={value.image}
        error={err(['image'])}
        onChange={(image) => onChange({ ...value, image })}
      />
    </>
  );
}

const ICON_LABELS = {
  truck: 'Delivery truck',
  shield: 'Shield',
  refresh: 'Returns arrows',
  chat: 'Chat bubble',
  leaf: 'Leaf',
  gift: 'Gift',
  card: 'Payment card',
  star: 'Star',
};

function BenefitsForm({ value, onChange, err }) {
  const { options } = useEditor();
  return (
    <>
      <CopyField
        label="Heading"
        value={value.title}
        max={80}
        onChange={(title) => onChange({ ...value, title })}
      />
      <ListEditor
        label="Benefits"
        items={value.items}
        max={6}
        itemLabel={(item, i) => text(item.title, `Benefit ${i + 1}`)}
        create={() => ({ icon: 'star', title: { en: 'New benefit' }, body: {} })}
        onChange={(items) => onChange({ ...value, items })}
        render={(item, set, i) => (
          <>
            <SelectField
              label="Icon"
              value={item.icon}
              options={options.benefitIcons.map((icon) => ({
                value: icon,
                label: ICON_LABELS[icon] ?? icon,
              }))}
              onChange={(icon) => set({ ...item, icon })}
            />
            <CopyField
              label="Title"
              value={item.title}
              max={60}
              error={err(['items', i, 'title'])}
              onChange={(title) => set({ ...item, title })}
            />
            <CopyField
              label="Text"
              value={item.body}
              max={160}
              onChange={(body) => set({ ...item, body })}
            />
          </>
        )}
      />
    </>
  );
}

function GalleryForm({ value, onChange, err }) {
  return (
    <>
      <CopyField
        label="Heading"
        value={value.title}
        max={80}
        onChange={(title) => onChange({ ...value, title })}
      />
      {value.images.length === 0 && (
        <p className="text-xs text-danger">Add at least one photo; the block needs one to save.</p>
      )}
      <ListEditor
        label="Photos"
        items={value.images}
        max={12}
        itemLabel={(_, i) => `Photo ${i + 1}`}
        create={() => ({ image: null, target: null })}
        onChange={(images) => onChange({ ...value, images })}
        render={(entry, set, i) => (
          <>
            <ImageField
              label="Photo"
              value={entry.image}
              error={err(['images', i, 'image'])}
              onChange={(image) => set({ ...entry, image })}
            />
            <ToggleRow
              label="Link the photo"
              checked={Boolean(entry.target)}
              onChange={(on) => set({ ...entry, target: on ? { type: 'catalog' } : null })}
            />
            {entry.target && (
              <TargetField value={entry.target} onChange={(target) => set({ ...entry, target })} />
            )}
          </>
        )}
      />
    </>
  );
}

function TitleOnlyForm({ value, onChange, hint }) {
  return (
    <>
      <CopyField
        label="Heading"
        value={value.title}
        max={80}
        onChange={(title) => onChange({ ...value, title })}
      />
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </>
  );
}

function ContactForm({ value, onChange }) {
  return (
    <>
      <CopyField
        label="Heading"
        value={value.title}
        max={80}
        onChange={(title) => onChange({ ...value, title })}
      />
      <CopyField
        label="Text"
        multiline
        value={value.body}
        max={300}
        onChange={(body) => onChange({ ...value, body })}
      />
      <ToggleRow
        label="Show phone"
        checked={value.showPhone}
        onChange={(showPhone) => onChange({ ...value, showPhone })}
      />
      <ToggleRow
        label="Show email"
        checked={value.showEmail}
        onChange={(showEmail) => onChange({ ...value, showEmail })}
      />
      <ToggleRow
        label="Show address"
        checked={value.showAddress}
        onChange={(showAddress) => onChange({ ...value, showAddress })}
      />
      <p className="text-xs text-muted">
        Details come from Contact and policies, or Store settings.
      </p>
    </>
  );
}

function TextSectionForm({ value, onChange, children }) {
  return (
    <>
      <CopyField
        label="Heading"
        value={value.title}
        max={80}
        onChange={(title) => onChange({ ...value, title })}
      />
      <CopyField
        label="Text"
        multiline
        value={value.body}
        max={300}
        onChange={(body) => onChange({ ...value, body })}
      />
      <p className="text-xs text-muted">{children}</p>
    </>
  );
}

const SaleSectionForm = (props) => (
  <TextSectionForm {...props}>
    Lists active promotions that need no code, with their end time. The section is hidden while none
    is running.
  </TextSectionForm>
);
const NewsletterSectionForm = (props) => (
  <TextSectionForm {...props}>
    Shoppers confirm by email. Delivery stays unverified until a mail provider is approved.
  </TextSectionForm>
);

const POLICY_LABELS = { shipping: 'Shipping', returns: 'Returns', privacy: 'Privacy' };

function PoliciesForm({ value, onChange, err }) {
  return (
    <>
      <CopyField
        label="Heading"
        value={value.title}
        max={80}
        onChange={(title) => onChange({ ...value, title })}
      />
      <fieldset className="grid gap-1">
        <legend className="mb-1 text-[13px] font-bold">Pages</legend>
        {Object.entries(POLICY_LABELS).map(([key, label]) => (
          <label key={key} className="flex min-h-9 items-center gap-2 text-[13px]">
            <input
              type="checkbox"
              className="size-4 accent-[var(--c-primary)]"
              checked={value.pages.includes(key)}
              onChange={(event) =>
                onChange({
                  ...value,
                  pages: event.target.checked
                    ? [...value.pages, key]
                    : value.pages.filter((p) => p !== key),
                })
              }
            />
            {label}
          </label>
        ))}
        {err(['pages']) && <p className="text-xs text-danger">{err(['pages'])}</p>}
      </fieldset>
    </>
  );
}

const FORMS = {
  hero: HeroForm,
  categoryTiles: CategoryTilesForm,
  productCollection: ProductCollectionForm,
  promo: PromoForm,
  benefits: BenefitsForm,
  gallery: GalleryForm,
  delivery: (props) => (
    <TitleOnlyForm {...props} hint="Lists the delivery methods and fees from Store settings." />
  ),
  contact: ContactForm,
  policies: PoliciesForm,
  reviews: (props) => (
    <TitleOnlyForm
      {...props}
      hint="Shows reviews you have published. The block is hidden while there are none."
    />
  ),
  newsletter: NewsletterSectionForm,
  sale: SaleSectionForm,
};

export function SectionForm(props) {
  const Form = FORMS[props.value.type];
  return Form ? <Form {...props} /> : null;
}
