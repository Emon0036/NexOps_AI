import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { describeAuthError } from '../auth/authErrors.js';
import { FormAlert } from '../auth/FormAlert.jsx';
import { Button } from '../../shared/ui/Button.jsx';
import { Card, CardHeader } from '../../shared/ui/Card.jsx';
import { Field, Input, Select, Textarea, Toggle } from '../../shared/ui/form.jsx';
import { useToast } from '../../shared/ui/Toast.jsx';
import { BrandPreview } from './BrandPreview.jsx';
import { ImageField } from './ImageUpload.jsx';
import { isHexColor, saveStorefront } from './storefrontApi.js';

const MAX_DELIVERY_OPTIONS = 6;
const DELIVERY_KINDS = [
  { value: 'standard', label: 'Standard' },
  { value: 'express', label: 'Express' },
  { value: 'pickup', label: 'Store pickup' },
];

/** Form state from the saved store, or sensible first-time values. */
function initialForm(data) {
  const s = data.storefront;
  if (!s) {
    return {
      slug: data.suggestion.slug,
      displayName: data.suggestion.displayName,
      tagline: '',
      heroTitle: '',
      heroBody: '',
      accentColor: '#b4471f',
      look: 'modern',
      logo: null,
      hero: null,
      contactEmail: '',
      contactPhone: '',
      contactAddress: '',
      shippingPolicy: '',
      returnsPolicy: '',
      privacyPolicy: '',
      freeDeliveryMin: '',
      deliveryOptions: [{ kind: 'standard', label: 'Standard delivery', fee: '', eta: '' }],
      guestCheckout: true,
      returnWindowDays: '7',
      aiChatEnabled: false,
      codEnabled: true,
      codNote: '',
    };
  }
  const text = (v) => v ?? '';
  return {
    slug: s.slug,
    displayName: text(s.displayName),
    tagline: text(s.tagline),
    heroTitle: text(s.heroTitle),
    heroBody: text(s.heroBody),
    accentColor: s.accentColor,
    look: s.look ?? 'modern',
    logo: s.logo,
    hero: s.hero,
    contactEmail: text(s.contactEmail),
    contactPhone: text(s.contactPhone),
    contactAddress: text(s.contactAddress),
    shippingPolicy: text(s.shippingPolicy),
    returnsPolicy: text(s.returnsPolicy),
    privacyPolicy: text(s.privacyPolicy),
    freeDeliveryMin: text(s.freeDeliveryMin),
    guestCheckout: s.guestCheckout ?? true,
    returnWindowDays: String(s.returnWindowDays ?? 7),
    deliveryOptions: s.deliveryOptions.map((o) => ({
      kind: o.kind ?? 'standard',
      label: o.label,
      fee: o.fee,
      eta: text(o.eta),
    })),
    aiChatEnabled: s.aiChatEnabled,
    codEnabled: s.codEnabled ?? true,
    codNote: text(s.codNote),
  };
}

function toBody(form) {
  return {
    slug: form.slug,
    displayName: form.displayName,
    tagline: form.tagline,
    heroTitle: form.heroTitle,
    heroBody: form.heroBody,
    accentColor: form.accentColor,
    look: form.look,
    logoMediaId: form.logo?.id ?? null,
    heroMediaId: form.hero?.id ?? null,
    contactEmail: form.contactEmail,
    contactPhone: form.contactPhone,
    contactAddress: form.contactAddress,
    shippingPolicy: form.shippingPolicy,
    returnsPolicy: form.returnsPolicy,
    privacyPolicy: form.privacyPolicy,
    freeDeliveryMin: form.freeDeliveryMin,
    deliveryOptions: form.deliveryOptions.map((o) => ({
      kind: o.kind,
      label: o.label,
      fee: o.fee,
      eta: o.eta,
    })),
    guestCheckout: form.guestCheckout,
    returnWindowDays: Number(form.returnWindowDays),
    aiChatEnabled: form.aiChatEnabled,
    codEnabled: form.codEnabled,
    codNote: form.codNote,
  };
}

export function StoreSettingsForm({ businessId, businessName, data, canManage, onSaved }) {
  const { toast } = useToast();
  const [form, setForm] = useState(() => initialForm(data));
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [pending, setPending] = useState(false);
  const set = (key) => (event) => setForm((f) => ({ ...f, [key]: event.target.value }));
  const setOption = (index, key) => (event) =>
    setForm((f) => ({
      ...f,
      deliveryOptions: f.deliveryOptions.map((o, i) =>
        i === index ? { ...o, [key]: event.target.value } : o,
      ),
    }));

  async function onSubmit(event) {
    event.preventDefault();
    setErrors({});
    setFormError('');
    setPending(true);
    try {
      const saved = await saveStorefront(businessId, toBody(form));
      setForm(initialForm(saved));
      onSaved(saved);
      toast({ title: 'Store settings saved' });
    } catch (error) {
      const { message, fields } = describeAuthError(error);
      setErrors(fields);
      setFormError(Object.keys(fields).length ? 'Check the highlighted fields.' : message);
    }
    setPending(false);
  }

  const origin = typeof window === 'undefined' ? '' : window.location.origin;

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="order-2 xl:sticky xl:top-20">
        <BrandPreview form={form} businessName={businessName} />
      </div>

      <form onSubmit={onSubmit} noValidate className="order-1 flex min-w-0 flex-col gap-5">
        {!canManage && (
          <p className="rounded-ui border border-line bg-surface-2 px-4 py-3 text-[13px] text-muted">
            Only the business owner can change store settings. You can publish products in the
            Products tab.
          </p>
        )}
        {formError && <FormAlert message={formError} />}
        <fieldset
          disabled={!canManage || pending}
          className="m-0 flex min-w-0 flex-col gap-5 border-0 p-0"
        >
          <Card>
            <CardHeader
              title="Address and brand"
              desc="How customers find and recognise your store"
            />
            <div className="grid gap-4 px-5 pb-5 sm:grid-cols-2">
              <Field
                label="Store address"
                error={errors.slug}
                hint={`${origin}/store/${form.slug || 'your-store'}`}
                className="sm:col-span-2"
              >
                {(ids) => (
                  <Input
                    {...ids}
                    maxLength={48}
                    autoCapitalize="none"
                    spellCheck={false}
                    value={form.slug}
                    onChange={set('slug')}
                  />
                )}
              </Field>
              <Field
                label="Store name"
                optional
                hint={`Defaults to ${businessName}`}
                error={errors.displayName}
              >
                {(ids) => (
                  <Input
                    {...ids}
                    maxLength={120}
                    value={form.displayName}
                    onChange={set('displayName')}
                  />
                )}
              </Field>
              <Field label="Tagline" optional error={errors.tagline}>
                {(ids) => (
                  <Input {...ids} maxLength={160} value={form.tagline} onChange={set('tagline')} />
                )}
              </Field>
              <Field label="Accent colour" error={errors.accentColor} hint="Buttons and links">
                {(ids) => (
                  <div className="flex gap-2">
                    <input
                      type="color"
                      aria-label="Pick accent colour"
                      value={isHexColor(form.accentColor) ? form.accentColor : '#b4471f'}
                      onChange={set('accentColor')}
                      className="h-9 w-12 shrink-0 cursor-pointer rounded-ui border border-line bg-surface p-1"
                    />
                    <Input
                      {...ids}
                      maxLength={7}
                      spellCheck={false}
                      value={form.accentColor}
                      onChange={set('accentColor')}
                    />
                  </div>
                )}
              </Field>
              <ImageField
                label="Logo"
                shape="square"
                hint="PNG with a transparent background works best."
                value={form.logo}
                businessId={businessId}
                disabled={!canManage}
                onChange={(logo) => setForm((f) => ({ ...f, logo }))}
              />
            </div>
          </Card>

          <Card>
            <CardHeader title="Home page" desc="The first thing customers see" />
            <div className="grid gap-4 px-5 pb-5">
              <Field
                label="Headline"
                optional
                error={errors.heroTitle}
                hint="Defaults to the store name"
              >
                {(ids) => (
                  <Input
                    {...ids}
                    maxLength={120}
                    value={form.heroTitle}
                    onChange={set('heroTitle')}
                  />
                )}
              </Field>
              <Field label="Introduction" optional error={errors.heroBody}>
                {(ids) => (
                  <Textarea
                    {...ids}
                    rows={2}
                    maxLength={300}
                    value={form.heroBody}
                    onChange={set('heroBody')}
                  />
                )}
              </Field>
              <ImageField
                label="Home page image"
                hint="A photo of your best-known product. Landscape, at least 1600 px wide."
                value={form.hero}
                businessId={businessId}
                disabled={!canManage}
                onChange={(hero) => setForm((f) => ({ ...f, hero }))}
              />
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Delivery"
              desc="Customers choose one at checkout; the fee is added to the order"
            />
            <div className="flex flex-col gap-3 px-5 pb-5">
              {errors.deliveryOptions && (
                <p className="text-xs text-danger">{errors.deliveryOptions}</p>
              )}
              {form.deliveryOptions.map((option, index) => (
                <div
                  key={index}
                  className="grid grid-cols-2 items-end gap-3 border-b border-line pb-3 last:border-b-0 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,0.7fr)_minmax(0,1fr)_auto]"
                >
                  <Field
                    label="Delivery option"
                    error={errors[`deliveryOptions.${index}.label`]}
                    className="col-span-2 sm:col-span-1"
                  >
                    {(ids) => (
                      <Input
                        {...ids}
                        maxLength={60}
                        value={option.label}
                        onChange={setOption(index, 'label')}
                      />
                    )}
                  </Field>
                  <Field label="Type" error={errors[`deliveryOptions.${index}.kind`]}>
                    {(ids) => (
                      <Select {...ids} value={option.kind} onChange={setOption(index, 'kind')}>
                        {DELIVERY_KINDS.map((kind) => (
                          <option key={kind.value} value={kind.value}>
                            {kind.label}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                  <Field label="Fee" error={errors[`deliveryOptions.${index}.fee`]}>
                    {(ids) => (
                      <Input
                        {...ids}
                        inputMode="decimal"
                        value={option.fee}
                        onChange={setOption(index, 'fee')}
                      />
                    )}
                  </Field>
                  <Field label="Delivery time" optional>
                    {(ids) => (
                      <Input
                        {...ids}
                        maxLength={60}
                        placeholder="2–3 days"
                        value={option.eta}
                        onChange={setOption(index, 'eta')}
                      />
                    )}
                  </Field>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove ${option.label || 'delivery option'}`}
                    onClick={() =>
                      setForm((f) => ({
                        ...f,
                        deliveryOptions: f.deliveryOptions.filter((_, i) => i !== index),
                      }))
                    }
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </div>
              ))}
              {form.deliveryOptions.length === 0 && (
                <p className="text-[13px] text-muted">
                  Add a delivery option before you publish the store.
                </p>
              )}
              <div className="flex flex-wrap items-end justify-between gap-3">
                <Button
                  size="sm"
                  icon={<Plus aria-hidden="true" />}
                  disabled={form.deliveryOptions.length >= MAX_DELIVERY_OPTIONS}
                  onClick={() =>
                    setForm((f) => ({
                      ...f,
                      deliveryOptions: [
                        ...f.deliveryOptions,
                        { kind: 'standard', label: '', fee: '', eta: '' },
                      ],
                    }))
                  }
                >
                  Add delivery option
                </Button>
                <Field
                  label="Free standard delivery from"
                  optional
                  error={errors.freeDeliveryMin}
                  className="w-44"
                >
                  {(ids) => (
                    <Input
                      {...ids}
                      inputMode="decimal"
                      value={form.freeDeliveryMin}
                      onChange={set('freeDeliveryMin')}
                    />
                  )}
                </Field>
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader title="Checkout" desc="Who can place an order" />
            <div className="flex items-start justify-between gap-4 px-5 pb-5">
              <div>
                <h3 className="text-[13.5px] font-bold">Guest checkout</h3>
                <p className="mt-0.5 max-w-prose text-[13px] text-muted">
                  Shoppers can order without an account and follow the order with a private link.
                  When this is off, they must sign in to your store first.
                </p>
              </div>
              <Toggle
                label="Allow guest checkout"
                checked={form.guestCheckout}
                disabled={!canManage}
                onChange={(guestCheckout) => setForm((f) => ({ ...f, guestCheckout }))}
              />
            </div>
            <div className="border-t border-line px-5 py-4">
              <Field
                label="Return requests"
                hint="How long after delivery signed-in shoppers can ask to return items. You approve each request."
                error={errors.returnWindowDays}
              >
                {(ids) => (
                  <Select {...ids} value={form.returnWindowDays} onChange={set('returnWindowDays')}>
                    <option value="0">Not accepted online</option>
                    {[...new Set(['3', '7', '14', '30', '60', '90', form.returnWindowDays])]
                      .filter((d) => d !== '0')
                      .sort((a, b) => a - b)
                      .map((days) => (
                        <option key={days} value={days}>
                          {days} days after delivery
                        </option>
                      ))}
                  </Select>
                )}
              </Field>
            </div>
          </Card>

          <Card>
            <CardHeader title="Payments" desc="How shoppers pay for store orders" />
            <div className="grid gap-4 px-5 pb-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="text-[13.5px] font-bold">Cash on delivery</h3>
                  <p className="mt-0.5 max-w-prose text-[13px] text-muted">
                    Shoppers pay the rider. Orders start as awaiting payment; record the payment on
                    the order once the cash reaches you. Turning this off stops new store orders.
                  </p>
                </div>
                <Toggle
                  label="Accept cash on delivery"
                  checked={form.codEnabled}
                  disabled={!canManage}
                  onChange={(codEnabled) => setForm((f) => ({ ...f, codEnabled }))}
                />
              </div>
              <Field
                label="Note shown at checkout"
                optional
                hint="For example: Please keep the exact amount ready."
                error={errors.codNote}
              >
                {(ids) => (
                  <Input {...ids} maxLength={200} value={form.codNote} onChange={set('codNote')} />
                )}
              </Field>
              <div className="flex items-start justify-between gap-4 border-t border-line pt-4">
                <div>
                  <h3 className="text-[13.5px] font-bold text-muted">Online payment</h3>
                  <p className="mt-0.5 max-w-prose text-[13px] text-muted">
                    Not available. No approved payment gateway is connected, so the store never asks
                    for card or mobile-wallet payments.
                  </p>
                </div>
                <Toggle label="Online payment" checked={false} disabled onChange={() => {}} />
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader title="Contact" desc="Shown in the store footer" />
            <div className="grid gap-4 px-5 pb-5 sm:grid-cols-2">
              <Field label="Email" optional error={errors.contactEmail}>
                {(ids) => (
                  <Input
                    {...ids}
                    type="email"
                    maxLength={254}
                    value={form.contactEmail}
                    onChange={set('contactEmail')}
                  />
                )}
              </Field>
              <Field label="Phone" optional error={errors.contactPhone}>
                {(ids) => (
                  <Input
                    {...ids}
                    type="tel"
                    maxLength={32}
                    value={form.contactPhone}
                    onChange={set('contactPhone')}
                  />
                )}
              </Field>
              <Field
                label="Address"
                optional
                error={errors.contactAddress}
                className="sm:col-span-2"
              >
                {(ids) => (
                  <Input
                    {...ids}
                    maxLength={300}
                    value={form.contactAddress}
                    onChange={set('contactAddress')}
                  />
                )}
              </Field>
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Policies"
              desc="Plain text, shown on their own pages and linked from checkout"
            />
            <div className="grid gap-4 px-5 pb-5">
              {[
                ['shippingPolicy', 'Shipping'],
                ['returnsPolicy', 'Returns and exchanges'],
                ['privacyPolicy', 'Privacy'],
              ].map(([key, label]) => (
                <Field key={key} label={label} optional error={errors[key]}>
                  {(ids) => (
                    <Textarea
                      {...ids}
                      rows={4}
                      maxLength={5000}
                      value={form[key]}
                      onChange={set(key)}
                    />
                  )}
                </Field>
              ))}
            </div>
          </Card>

          <Card>
            <div className="flex items-start justify-between gap-4 p-5">
              <div>
                <h2 className="font-head text-[17px] leading-snug font-semibold">Customer chat</h2>
                <p className="mt-1 max-w-prose text-[13px] text-muted">
                  Adds a chat window to your store. An AI assistant answers from your published
                  products, prices, delivery options and policies, and shoppers can ask for a
                  person. Chats appear in the Unified Inbox under Website chat and are deleted after
                  a period without messages (30 days unless your host changed it). The AI answers
                  only after the data-sharing notice is accepted on the AI page; until then, chats
                  go straight to your team.
                </p>
              </div>
              <Toggle
                label="Allow customer chat"
                checked={form.aiChatEnabled}
                disabled={!canManage}
                onChange={(aiChatEnabled) => setForm((f) => ({ ...f, aiChatEnabled }))}
              />
            </div>
          </Card>
        </fieldset>

        {canManage && (
          <div className="flex justify-end">
            <Button type="submit" variant="primary" loading={pending}>
              Save changes
            </Button>
          </div>
        )}
      </form>
    </div>
  );
}
