import { useState } from 'react';
import { useBusiness } from '../../app/businessContext.js';
import { describeAuthError } from '../auth/authErrors.js';
import { FormAlert } from '../auth/FormAlert.jsx';
import { BUSINESS_CATEGORIES, updateBusiness } from '../businesses/businessApi.js';
import { Button } from '../../shared/ui/Button.jsx';
import { Card, CardHeader, PageHeader } from '../../shared/ui/Card.jsx';
import { Field, Input, Select, Textarea, Toggle } from '../../shared/ui/form.jsx';
import { PreviewNotice } from '../../shared/ui/states.jsx';
import { Tabs } from '../../shared/ui/Tabs.jsx';
import { useToast } from '../../shared/ui/Toast.jsx';
import { AccountTab } from './AccountTab.jsx';
import { ActivityTab } from './ActivityTab.jsx';

const SAVE_LATER = 'Saving settings arrives in a later phase';

function BusinessTab({ business, onSaved }) {
  const { toast } = useToast();
  const initial = {
    name: business.name,
    category: business.category ?? '',
    contactEmail: business.contactEmail ?? '',
    phone: business.phone ?? '',
    description: business.description ?? '',
  };
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [pending, setPending] = useState(false);
  const update = (key) => (event) => setForm((f) => ({ ...f, [key]: event.target.value }));
  const changed = Object.keys(initial).filter((key) => form[key] !== initial[key]);
  const categories =
    BUSINESS_CATEGORIES.includes(initial.category) || !initial.category
      ? BUSINESS_CATEGORIES
      : [initial.category, ...BUSINESS_CATEGORIES];

  async function onSubmit(event) {
    event.preventDefault();
    if (!form.name.trim()) {
      setErrors({ name: 'Enter the business name.' });
      return;
    }
    if (changed.length === 0) return;
    setErrors({});
    setFormError('');
    setPending(true);
    try {
      const body = Object.fromEntries(changed.map((key) => [key, form[key].trim() || null]));
      body.name = form.name.trim();
      const saved = await updateBusiness(business.id, body);
      onSaved(saved);
      toast({ title: 'Business profile saved' });
    } catch (error) {
      const { message, fields } = describeAuthError(error);
      setErrors(fields);
      setFormError(message);
    }
    setPending(false);
  }

  return (
    <Card>
      <CardHeader title="Business profile" desc="Shown on invoices and customer messages" />
      <form className="grid gap-4 px-5 pb-5 sm:grid-cols-2" onSubmit={onSubmit} noValidate>
        {formError && (
          <div className="sm:col-span-2">
            <FormAlert message={formError} />
          </div>
        )}
        <Field label="Business name" error={errors.name}>
          {(ids) => <Input {...ids} maxLength={120} value={form.name} onChange={update('name')} />}
        </Field>
        <Field label="Category" optional error={errors.category}>
          {(ids) => (
            <Select {...ids} value={form.category} onChange={update('category')}>
              <option value="">No category</option>
              {categories.map((category) => (
                <option key={category}>{category}</option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Contact email" optional error={errors.contactEmail}>
          {(ids) => (
            <Input
              {...ids}
              type="email"
              maxLength={254}
              value={form.contactEmail}
              onChange={update('contactEmail')}
            />
          )}
        </Field>
        <Field label="Contact phone" optional error={errors.phone}>
          {(ids) => (
            <Input
              {...ids}
              inputMode="tel"
              maxLength={32}
              value={form.phone}
              onChange={update('phone')}
            />
          )}
        </Field>
        <Field label="Description" optional error={errors.description} className="sm:col-span-2">
          {(ids) => (
            <Textarea
              {...ids}
              rows={3}
              maxLength={1000}
              value={form.description}
              onChange={update('description')}
            />
          )}
        </Field>
        <Field label="Currency" hint="Other currencies are not supported yet.">
          {(ids) => (
            <Input {...ids} value={`${business.currency} — Bangladeshi Taka (৳)`} readOnly />
          )}
        </Field>
        <div className="flex items-end justify-end sm:col-span-2">
          <Button type="submit" variant="primary" loading={pending} disabled={changed.length === 0}>
            Save changes
          </Button>
        </div>
      </form>
    </Card>
  );
}

function NotificationsTab() {
  const [prefs, setPrefs] = useState({ orders: true, messages: true, stock: false });
  const items = [
    ['orders', 'New orders', 'When an order is created or changes status.'],
    ['messages', 'Unassigned messages', 'When a customer message waits more than 15 minutes.'],
    ['stock', 'Low stock', 'When a variant falls below its alert level.'],
  ];
  return (
    <Card>
      <CardHeader title="Notifications" desc="Email notifications are not sent yet" />
      <ul className="divide-y divide-line px-5 pb-2">
        {items.map(([key, label, desc]) => (
          <li key={key} className="flex items-center justify-between gap-4 py-3">
            <div>
              <p className="text-[13px] font-medium">{label}</p>
              <p className="text-xs text-muted">{desc}</p>
            </div>
            <Toggle
              label={label}
              checked={prefs[key]}
              onChange={(value) => setPrefs((current) => ({ ...current, [key]: value }))}
            />
          </li>
        ))}
      </ul>
      <div className="flex justify-end px-5 pb-5">
        <Button variant="primary" unavailable={SAVE_LATER}>
          Save changes
        </Button>
      </div>
    </Card>
  );
}

export default function SettingsPage() {
  const { business, updateBusiness: setBusiness } = useBusiness();
  const [tab, setTab] = useState('business');
  return (
    <>
      <PageHeader title="Settings" desc={`Settings for ${business.name} and your account.`} />
      <PreviewNotice className="mb-4">
        Business, Account and Activity are live. Notification settings are a preview and are not
        saved yet.
      </PreviewNotice>
      <Tabs
        label="Settings sections"
        value={tab}
        onChange={setTab}
        controls="settings-panel"
        options={[
          { value: 'business', label: 'Business' },
          { value: 'account', label: 'Account' },
          { value: 'notifications', label: 'Notifications' },
          { value: 'activity', label: 'Activity' },
        ]}
        className="mb-4"
      />
      <div id="settings-panel" role="tabpanel" className="max-w-3xl">
        {tab === 'business' && (
          <BusinessTab key={business.updatedAt} business={business} onSaved={setBusiness} />
        )}
        {tab === 'account' && <AccountTab />}
        {tab === 'notifications' && <NotificationsTab />}
        {tab === 'activity' && <ActivityTab />}
      </div>
    </>
  );
}
