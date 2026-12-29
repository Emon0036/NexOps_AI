import { FileText, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useResource } from '../../shared/lib/useResource.js';
import { Badge } from '../../shared/ui/Badge.jsx';
import { Button } from '../../shared/ui/Button.jsx';
import { Card } from '../../shared/ui/Card.jsx';
import { Field, Input, Select, Textarea } from '../../shared/ui/form.jsx';
import { EmptyState } from '../../shared/ui/states.jsx';
import { useToast } from '../../shared/ui/Toast.jsx';
import { describeAuthError } from '../auth/authErrors.js';
import { FormAlert } from '../auth/FormAlert.jsx';
import { Loaded, PanelHeading } from './PanelParts.jsx';
import {
  deleteContent,
  getNewsletter,
  listContent,
  saveContent,
  setContentStatus,
} from './marketingApi.js';

const KINDS = { about: 'About page', faq: 'Question and answer', journal: 'Journal post' };
const BLANK = { kind: 'about', title: '', slug: '', body: '' };

function EntryForm({ businessId, initial, onSaved, onCancel }) {
  const { toast } = useToast();
  const [form, setForm] = useState(initial.form);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setErrors({});
    setError('');
    const { slug, ...rest } = form;
    try {
      const data = await saveContent(
        businessId,
        { ...rest, ...(form.kind === 'journal' && slug ? { slug } : {}) },
        initial.id,
      );
      toast({ title: 'Saved' });
      onSaved(data);
    } catch (e) {
      const { message, fields } = describeAuthError(e);
      setErrors(fields);
      setError(message);
      setBusy(false);
    }
  }

  return (
    <Card>
      <PanelHeading title={initial.id ? 'Edit entry' : 'New entry'}>
        Plain text. Write only what is true about your store.
      </PanelHeading>
      <form onSubmit={submit} className="grid gap-4 p-5" noValidate>
        <FormAlert>{error}</FormAlert>
        <Field label="Type">
          {(ids) => (
            <Select
              {...ids}
              value={form.kind}
              onChange={set('kind')}
              disabled={Boolean(initial.id)}
            >
              {Object.entries(KINDS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={form.kind === 'faq' ? 'Question' : 'Title'} error={errors.title}>
          {(ids) => <Input {...ids} maxLength={160} value={form.title} onChange={set('title')} />}
        </Field>
        {form.kind === 'journal' && (
          <Field label="Web address" error={errors.slug} hint="Lowercase words with hyphens.">
            {(ids) => <Input {...ids} maxLength={80} value={form.slug} onChange={set('slug')} />}
          </Field>
        )}
        <Field label={form.kind === 'faq' ? 'Answer' : 'Text'} error={errors.body}>
          {(ids) => <Textarea {...ids} rows={8} value={form.body} onChange={set('body')} />}
        </Field>
        <div className="flex gap-2">
          <Button type="submit" variant="primary" loading={busy}>
            Save
          </Button>
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}

function Newsletter({ businessId }) {
  const resource = useResource(`newsletter:${businessId}`, (s) => getNewsletter(businessId, s));
  return (
    <Loaded resource={resource} what="Newsletter numbers">
      {(data) => (
        <Card>
          <PanelHeading title="Newsletter">
            {data.delivery === 'disabled'
              ? 'Email sending is off, so shoppers cannot confirm a sign-up yet.'
              : 'Delivery is unverified: no live email provider has been approved.'}{' '}
            Add the Newsletter sign-up block in the store editor.
          </PanelHeading>
          <dl className="grid grid-cols-3 gap-3 p-5 text-[13px]">
            {[
              ['Subscribed', data.subscribed],
              ['Waiting to confirm', data.pending],
              ['Unsubscribed', data.unsubscribed],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-muted">{label}</dt>
                <dd className="text-xl font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        </Card>
      )}
    </Loaded>
  );
}

export function ContentPanel({ businessId, canPublish }) {
  const { toast } = useToast();
  const resource = useResource(`store-content:${businessId}`, (s) => listContent(businessId, s));
  const [editing, setEditing] = useState(null);

  async function change(action, title) {
    try {
      resource.setData(await action());
      toast({ title });
    } catch (e) {
      toast({ title: describeAuthError(e).message, tone: 'error' });
    }
  }

  return (
    <div className="grid gap-5">
      <Loaded resource={resource} what="Pages">
        {({ entries }) => (
          <>
            {editing && (
              <EntryForm
                key={editing.id ?? 'new'}
                businessId={businessId}
                initial={editing}
                onSaved={(data) => {
                  resource.setData(data);
                  setEditing(null);
                }}
                onCancel={() => setEditing(null)}
              />
            )}
            <Card className="overflow-hidden">
              <PanelHeading
                title="Pages, questions and journal"
                action={
                  <Button variant="primary" onClick={() => setEditing({ form: BLANK })}>
                    New entry
                  </Button>
                }
              >
                Shoppers see only published entries. Shipping, returns and privacy text stays in
                Store settings.
              </PanelHeading>
              {entries.length === 0 ? (
                <EmptyState
                  icon={<FileText />}
                  title="Nothing written yet"
                  body="Add an About page, answers to common questions or a journal post."
                  headingLevel="h3"
                />
              ) : (
                <ul className="m-0 list-none p-0" aria-label="Store content">
                  {entries.map((entry) => {
                    const published = entry.status === 'published';
                    const locked = published && !canPublish;
                    return (
                      <li
                        key={entry.id}
                        className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-3 first:border-t-0"
                      >
                        <div className="min-w-0 flex-1 basis-52">
                          <p className="text-[13px] font-medium break-words">{entry.title}</p>
                          <p className="text-xs text-muted">{KINDS[entry.kind]}</p>
                        </div>
                        <Badge tone={published ? 'success' : 'neutral'}>
                          {published ? 'Published' : 'Draft'}
                        </Badge>
                        {canPublish && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() =>
                              change(
                                () =>
                                  setContentStatus(
                                    businessId,
                                    entry.id,
                                    published ? 'draft' : 'published',
                                  ),
                                published ? 'Unpublished' : 'Published',
                              )
                            }
                          >
                            {published ? 'Unpublish' : 'Publish'}
                          </Button>
                        )}
                        {!locked && (
                          <>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() =>
                                setEditing({
                                  id: entry.id,
                                  form: {
                                    kind: entry.kind,
                                    title: entry.title,
                                    slug: entry.kind === 'journal' ? entry.slug : '',
                                    body: entry.body,
                                  },
                                })
                              }
                            >
                              Edit
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Delete ${entry.title}`}
                              onClick={() =>
                                change(() => deleteContent(businessId, entry.id), 'Deleted')
                              }
                            >
                              <Trash2 aria-hidden="true" />
                            </Button>
                          </>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          </>
        )}
      </Loaded>
      <Newsletter businessId={businessId} />
    </div>
  );
}
