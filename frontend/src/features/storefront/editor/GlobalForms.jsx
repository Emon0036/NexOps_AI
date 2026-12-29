import { Lock } from 'lucide-react';
import { Button } from '../../../shared/ui/Button.jsx';
import { formatMoney } from '../storefrontApi.js';
import { LANGUAGE_LABELS, useEditor } from './editorContext.js';
import {
  ColorField,
  CopyField,
  ListEditor,
  MediaIdField,
  SelectField,
  TargetField,
  TextField,
  ToggleRow,
} from './fields.jsx';

/** Store-wide settings of the theme document. Each form edits one top-level part. */

const FONT_LABELS = {
  newsreader: 'Newsreader (serif)',
  inter: 'Inter (sans-serif)',
  'hind-siliguri': 'Hind Siliguri (Bangla-first)',
};
const MODE_LABELS = { light: 'Light', dark: 'Dark', system: 'Follow the visitor’s device' };
const SPACING_LABELS = { compact: 'Compact', comfortable: 'Comfortable', airy: 'Airy' };
const SHAPE_LABELS = { square: 'Square', soft: 'Soft corners', pill: 'Pill' };
const CROP_LABELS = { portrait: 'Portrait 4:5', square: 'Square 1:1', landscape: 'Landscape 4:3' };
const DENSITY_LABELS = {
  compact: 'Compact (more per row)',
  comfortable: 'Comfortable',
  spacious: 'Spacious (larger photos)',
};
const labelled = (values, labels) => values.map((v) => ({ value: v, label: labels[v] ?? v }));

function Group({ title, children }) {
  return (
    <section className="grid gap-3 border-t border-line pt-4 first:border-t-0 first:pt-0">
      <h3 className="text-[13.5px] font-bold">{title}</h3>
      {children}
    </section>
  );
}

function Palette({ mode, theme, onChange, err }) {
  const { preset } = useEditor();
  const base = preset[mode];
  const overrides = theme[mode] ?? {};
  const set = (key, color) => {
    const next = { ...overrides };
    if (color === undefined) delete next[key];
    else next[key] = color;
    onChange({ ...theme, [mode]: next });
  };
  const paper = overrides.paper ?? base.paper;
  return (
    <>
      <ColorField
        label="Accent"
        value={overrides.accent}
        fallback={base.accent}
        against={paper}
        minRatio={3}
        error={err([mode, 'accent'])}
        onChange={(c) => set('accent', c)}
      />
      <ColorField
        label="Page background"
        value={overrides.paper}
        fallback={base.paper}
        against={base.ink}
        minRatio={4.5}
        error={err([mode, 'paper'])}
        onChange={(c) => set('paper', c)}
      />
      <ColorField
        label="Cards and panels"
        value={overrides.surface}
        fallback={base.surface}
        against={base.ink}
        minRatio={4.5}
        error={err([mode, 'surface'])}
        onChange={(c) => set('surface', c)}
      />
    </>
  );
}

function BrandForm({ doc, set, err }) {
  const { options, preset } = useEditor();
  const theme = doc.theme;
  const pick = (key) => theme[key] ?? preset[key];
  const setTheme = (key, value) => set('theme', { ...theme, [key]: value });
  return (
    <>
      <Group title="Brand">
        <TextField
          label="Store name"
          placeholder="Uses the name from Store settings"
          value={doc.brand.name}
          max={120}
          error={err(['brand', 'name'])}
          onChange={(name) => set('brand', { ...doc.brand, name })}
        />
        <CopyField
          label="Tagline"
          value={doc.brand.tagline}
          max={160}
          onChange={(tagline) => set('brand', { ...doc.brand, tagline })}
        />
        <MediaIdField
          label="Logo"
          hint="Empty uses the logo from Store settings."
          value={doc.brand.logoMediaId}
          onChange={(logoMediaId) => set('brand', { ...doc.brand, logoMediaId })}
        />
        <MediaIdField
          label="Favicon"
          hint="A square image, at least 64 px."
          value={doc.brand.faviconMediaId}
          onChange={(faviconMediaId) => set('brand', { ...doc.brand, faviconMediaId })}
        />
      </Group>
      <Group title="Type">
        <SelectField
          label="Headings"
          value={pick('headingFont')}
          options={labelled(options.fonts, FONT_LABELS)}
          onChange={(v) => setTheme('headingFont', v)}
        />
        <SelectField
          label="Text and controls"
          value={pick('bodyFont')}
          options={labelled(options.fonts, FONT_LABELS)}
          onChange={(v) => setTheme('bodyFont', v)}
        />
      </Group>
      <Group title="Colours">
        <SelectField
          label="Colour mode"
          value={pick('mode')}
          options={labelled(options.modes, MODE_LABELS)}
          onChange={(v) => setTheme('mode', v)}
        />
        <p className="text-xs font-medium text-muted">Light</p>
        <Palette
          mode="light"
          theme={theme}
          err={(p) => err(['theme', ...p])}
          onChange={(t) => set('theme', t)}
        />
        {pick('mode') !== 'light' && (
          <>
            <p className="text-xs font-medium text-muted">Dark</p>
            <Palette
              mode="dark"
              theme={theme}
              err={(p) => err(['theme', ...p])}
              onChange={(t) => set('theme', t)}
            />
          </>
        )}
      </Group>
      <Group title="Layout">
        <SelectField
          label="Spacing between sections"
          value={pick('spacing')}
          options={labelled(options.spacing, SPACING_LABELS)}
          onChange={(v) => setTheme('spacing', v)}
        />
        <SelectField
          label="Button shape"
          value={pick('buttonShape')}
          options={labelled(options.buttonShapes, SHAPE_LABELS)}
          onChange={(v) => setTheme('buttonShape', v)}
        />
        <SelectField
          label="Product photo crop"
          value={pick('photoCrop')}
          options={labelled(options.photoCrops, CROP_LABELS)}
          onChange={(v) => setTheme('photoCrop', v)}
        />
        <SelectField
          label="Product listing density"
          value={pick('density')}
          options={labelled(options.densities, DENSITY_LABELS)}
          onChange={(v) => setTheme('density', v)}
        />
      </Group>
    </>
  );
}

function LanguagesForm({ doc, set, err }) {
  const { options } = useEditor();
  const { enabled, default: fallback } = doc.locales;
  return (
    <>
      {options.locales.map((code) => (
        <ToggleRow
          key={code}
          label={LANGUAGE_LABELS[code]}
          hint={code === fallback ? 'Default language' : undefined}
          checked={enabled.includes(code)}
          onChange={(on) => {
            if (!on && enabled.length === 1) return;
            const next = on ? [...enabled, code] : enabled.filter((c) => c !== code);
            set('locales', {
              enabled: next,
              default: next.includes(fallback) ? fallback : next[0],
            });
          }}
        />
      ))}
      {enabled.length > 1 && (
        <SelectField
          label="Default language"
          value={fallback}
          options={enabled.map((c) => ({ value: c, label: LANGUAGE_LABELS[c] }))}
          error={err(['locales'])}
          onChange={(value) => set('locales', { enabled, default: value })}
        />
      )}
      <p className="text-xs text-muted">
        With two languages, every text field asks for both, and shoppers can switch in the header.
      </p>
    </>
  );
}

function LinkFields({ link, set, err, base }) {
  return (
    <>
      <CopyField
        label="Label"
        value={link.label}
        max={40}
        error={err([...base, 'label'])}
        onChange={(label) => set({ ...link, label })}
      />
      <TargetField
        value={link.target}
        error={err([...base, 'target'])}
        onChange={(target) => set({ ...link, target })}
      />
    </>
  );
}

const linkName = (link, i) => link.label?.en || link.label?.bn || `Link ${i + 1}`;

function HeaderForm({ doc, set, err }) {
  const header = doc.header;
  const announcement = header.announcement;
  return (
    <>
      <Group title="Announcement bar">
        <ToggleRow
          label="Show announcement"
          checked={announcement.enabled}
          onChange={(enabled) =>
            set('header', { ...header, announcement: { ...announcement, enabled } })
          }
        />
        {announcement.enabled && (
          <>
            <CopyField
              label="Text"
              value={announcement.text}
              max={140}
              error={err(['header', 'announcement', 'text'])}
              onChange={(text) =>
                set('header', { ...header, announcement: { ...announcement, text } })
              }
            />
            <ToggleRow
              label="Link the announcement"
              checked={Boolean(announcement.target)}
              onChange={(on) =>
                set('header', {
                  ...header,
                  announcement: { ...announcement, target: on ? { type: 'catalog' } : null },
                })
              }
            />
            {announcement.target && (
              <TargetField
                value={announcement.target}
                onChange={(target) =>
                  set('header', { ...header, announcement: { ...announcement, target } })
                }
              />
            )}
          </>
        )}
      </Group>
      <Group title="Navigation">
        <p className="text-xs text-muted">No links means the header lists your categories.</p>
        <ListEditor
          label="Header links"
          items={header.links}
          max={8}
          itemLabel={linkName}
          create={() => ({ label: { en: 'New link' }, target: { type: 'catalog' }, children: [] })}
          onChange={(links) => set('header', { ...header, links })}
          render={(link, setLink, i) => (
            <>
              <LinkFields link={link} set={setLink} err={err} base={['header', 'links', i]} />
              <ListEditor
                label="Sub-links"
                items={link.children ?? []}
                max={8}
                itemLabel={linkName}
                create={() => ({ label: { en: 'Sub-link' }, target: { type: 'catalog' } })}
                onChange={(children) => setLink({ ...link, children })}
                render={(child, setChild, j) => (
                  <LinkFields
                    link={child}
                    set={setChild}
                    err={err}
                    base={['header', 'links', i, 'children', j]}
                  />
                )}
              />
            </>
          )}
        />
      </Group>
    </>
  );
}

function FooterForm({ doc, set, err }) {
  const footer = doc.footer;
  return (
    <>
      <CopyField
        label="Footer note"
        multiline
        value={footer.note}
        max={200}
        onChange={(note) => set('footer', { ...footer, note })}
      />
      <ListEditor
        label="Footer links"
        items={footer.links}
        max={12}
        itemLabel={linkName}
        create={() => ({ label: { en: 'New link' }, target: { type: 'info', page: 'contact' } })}
        onChange={(links) => set('footer', { ...footer, links })}
        render={(link, setLink, i) => (
          <LinkFields link={link} set={setLink} err={err} base={['footer', 'links', i]} />
        )}
      />
      <p className="text-xs text-muted">
        Policy, tracking and contact links always stay in the footer.
      </p>
    </>
  );
}

function ProductForm({ doc, set }) {
  const product = doc.product;
  const toggle = (key, label, hint) => (
    <ToggleRow
      label={label}
      hint={hint}
      checked={product[key]}
      onChange={(on) => set('product', { ...product, [key]: on })}
    />
  );
  return (
    <>
      {toggle('showBrand', 'Show the brand', 'Above the product name, when a brand is set.')}
      {toggle('showVariants', 'Show variant choices', 'Links to the other sizes or colours.')}
      {toggle('showDelivery', 'Show delivery fees')}
      {toggle('showSku', 'Show the item code')}
      <p className="text-xs text-muted">
        Price, stock and the purchase button always show; they come from the catalog.
      </p>
    </>
  );
}

/** Read-only summary of the owner-only checkout settings, which are not part of the theme. */
function ProtectedCheckout({ storefront, canManage, onOpenSettings }) {
  const options = storefront?.deliveryOptions ?? [];
  return (
    <section
      className="grid gap-2 rounded-ui border border-line p-3"
      aria-labelledby="protected-heading"
    >
      <h3 id="protected-heading" className="flex items-center gap-1.5 text-[13.5px] font-bold">
        <Lock className="size-3.5" aria-hidden="true" />
        Protected checkout settings
      </h3>
      <p className="text-xs text-muted">
        Owners change these in Store settings. They are not part of the theme and publishing a theme
        never changes them.
      </p>
      <dl className="grid gap-1 text-[13px]">
        <div className="flex justify-between gap-2">
          <dt className="text-muted">Delivery methods</dt>
          <dd className="text-right">
            {options.length
              ? options
                  .map((o) => `${o.label} (${formatMoney(o.fee, storefront.currency ?? 'BDT')})`)
                  .join(', ')
              : 'None yet'}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-muted">Cash on delivery</dt>
          <dd>{storefront?.codEnabled ? 'On' : 'Off'}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-muted">Online payment</dt>
          <dd>Not available yet</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-muted">Guest checkout</dt>
          <dd>On until customer accounts arrive</dd>
        </div>
      </dl>
      <p className="text-xs text-muted">
        Always on and not adjustable: server-side prices and stock, order limits, phone checks and
        request forgery protection.
      </p>
      {canManage && (
        <Button size="sm" className="justify-self-start" onClick={onOpenSettings}>
          Open Store settings
        </Button>
      )}
    </section>
  );
}

function CheckoutForm({ doc, set, storefront, canManage, onOpenSettings }) {
  return (
    <>
      <CopyField
        label="Note at the top of checkout"
        multiline
        value={doc.checkout.note}
        max={200}
        onChange={(note) => set('checkout', { ...doc.checkout, note })}
      />
      <SelectField
        label="Chat button position"
        value={doc.chat.placement}
        options={[
          { value: 'right', label: 'Bottom right' },
          { value: 'left', label: 'Bottom left' },
        ]}
        onChange={(placement) => set('chat', { placement })}
      />
      <ProtectedCheckout
        storefront={storefront}
        canManage={canManage}
        onOpenSettings={onOpenSettings}
      />
    </>
  );
}

const POLICY_FIELDS = [
  ['shipping', 'Shipping policy'],
  ['returns', 'Returns policy'],
  ['privacy', 'Privacy policy'],
];

function ContentForm({ doc, set, err, storefront }) {
  const content = doc.content;
  const setContact = (key, value) =>
    set('content', { ...content, contact: { ...content.contact, [key]: value } });
  return (
    <>
      <Group title="Contact">
        <p className="text-xs text-muted">Empty fields use Store settings.</p>
        <TextField
          label="Email"
          type="email"
          max={254}
          placeholder={storefront?.contactEmail ?? ''}
          value={content.contact.email}
          error={err(['content', 'contact', 'email'])}
          onChange={(v) => setContact('email', v)}
        />
        <TextField
          label="Phone"
          max={32}
          placeholder={storefront?.contactPhone ?? ''}
          value={content.contact.phone}
          onChange={(v) => setContact('phone', v)}
        />
        <TextField
          label="Address"
          max={300}
          placeholder={storefront?.contactAddress ?? ''}
          value={content.contact.address}
          onChange={(v) => setContact('address', v)}
        />
      </Group>
      <Group title="Policies">
        <p className="text-xs text-muted">Empty uses the policy from Store settings.</p>
        {POLICY_FIELDS.map(([key, label]) => (
          <CopyField
            key={key}
            label={label}
            multiline
            max={5000}
            value={content.policies[key]}
            onChange={(v) =>
              set('content', { ...content, policies: { ...content.policies, [key]: v } })
            }
          />
        ))}
      </Group>
    </>
  );
}

const FORMS = {
  brand: BrandForm,
  languages: LanguagesForm,
  header: HeaderForm,
  footer: FooterForm,
  product: ProductForm,
  checkout: CheckoutForm,
  content: ContentForm,
};

export function GlobalForm({ panel, ...props }) {
  const Form = FORMS[panel];
  return Form ? <Form {...props} /> : null;
}
