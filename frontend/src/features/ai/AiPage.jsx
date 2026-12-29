import { useSearchParams } from 'react-router';
import { Copilot } from './Copilot.jsx';
import {
  BookOpen,
  FlaskConical,
  Lock,
  MessageCircleQuestion,
  Pencil,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { useBusiness } from '../../app/businessContext.js';
import { useResource } from '../../shared/lib/useResource.js';
import { Badge } from '../../shared/ui/Badge.jsx';
import { Button } from '../../shared/ui/Button.jsx';
import { Card, CardHeader, PageHeader } from '../../shared/ui/Card.jsx';
import { Field, Input, Select, Textarea, Toggle } from '../../shared/ui/form.jsx';
import { EmptyState, ErrorState, Skeleton } from '../../shared/ui/states.jsx';
import { Tabs } from '../../shared/ui/Tabs.jsx';
import { useToast } from '../../shared/ui/Toast.jsx';
import {
  aiErrorMessage,
  askInventoryAssistant,
  createKnowledge,
  deleteKnowledge,
  getAiSettings,
  getAiUsage,
  getKnowledge,
  testAiReply,
  updateAiSettings,
  updateKnowledge,
} from './aiApi.js';
import { getChannels } from '../inbox/messengerApi.js';
import { SuggestionView } from './SuggestionView.jsx';
import { InventoryAlerts } from '../inventory/InventoryAlerts.jsx';

const TITLE_MAX = 160;
const BODY_MAX = 2000;
const TEST_MAX = 1000;

function SafetyCard() {
  return (
    <Card>
      <CardHeader icon={<ShieldCheck className="text-success" />} title="Safety rules" />
      <ul className="space-y-2 px-5 pb-5 text-[13px] text-muted">
        <li>
          Uses only this business’s knowledge, its products and the open conversation. A Page that
          promotes a store uses the items promoted on it instead.
        </li>
        <li>
          Website chat uses the store’s published items, policies and FAQ. Questions about placed
          orders are answered by NexOps for the signed-in customer and never sent to the AI.
        </li>
        <li>Never invents prices, stock, policies or order status; asks or hands over instead.</li>
        <li>
          Drafts by default: a person edits and sends each reply. Only when the owner turns on the
          auto-pilot are confident, sourced answers sent automatically, labelled “Sent by AI”.
        </li>
        <li>Cannot create orders, change payments or take any other action.</li>
      </ul>
    </Card>
  );
}

function settingsLimits(usage) {
  return usage.status === 'ready'
    ? `up to ${usage.data.usage.autopilotLimit} per day for the business`
    : 'with a daily limit';
}

function DisclosureText({ providerName }) {
  return (
    <p className="text-xs text-muted">
      When someone asks for a draft, the latest messages of that conversation (without the
      customer’s name or Messenger ID), your active knowledge entries and matching product names,
      prices and stock are sent to {providerName ?? 'the AI provider'} to generate the draft. When
      the owner asks the inventory assistant, the question, product names, SKUs, categories, prices,
      stock levels and recent quantity changes are sent (no adjustment notes, costs, customer
      records or orders). Do not include personal details in inventory questions. Business reports
      share only the report topic and applicable explanation options, not your question, names or
      amounts. NexOps stores usage counts only, not the text. Use synthetic or authorized messages
      while testing.
    </p>
  );
}

function SettingsTab({ businessId, canEdit }) {
  const { toast } = useToast();
  const resource = useResource(`ai:settings:${businessId}`, (signal) =>
    getAiSettings(businessId, signal),
  );
  const usage = useResource(canEdit ? `ai:usage:${businessId}` : null, (signal) =>
    getAiUsage(businessId, signal),
  );
  const knowledge = useResource(canEdit ? `ai:knowledge:${businessId}` : null, (signal) =>
    getKnowledge(businessId, signal),
  );
  const [form, setForm] = useState(null);
  const [accepted, setAccepted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  if (resource.status === 'loading') return <Skeleton className="h-64" />;
  if (resource.status === 'error') {
    return (
      <ErrorState
        body="AI settings could not be loaded."
        action={<Button onClick={resource.reload}>Try again</Button>}
      />
    );
  }
  const { settings, provider } = resource.data;
  const values = form ?? settings;
  const needsDisclosure = values.enabled && !settings.disclosureAccepted;
  const set = (key) => (value) =>
    setForm({
      ...values,
      [key]: value,
      // Auto-pilot cannot run without suggestions.
      ...(key === 'enabled' && !value ? { autopilot: false } : {}),
    });
  const autopilotAvailable = canEdit && provider.available && values.enabled;
  const hasActiveKnowledge =
    knowledge.status === 'ready' && knowledge.data.entries.some((entry) => entry.active);

  async function save(event) {
    event.preventDefault();
    if (needsDisclosure && !accepted) {
      setError('Accept the data-sharing notice to turn on suggestions.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const data = await updateAiSettings(businessId, {
        enabled: values.enabled,
        autopilot: values.enabled && values.autopilot,
        tone: values.tone,
        replyLanguage: values.replyLanguage,
        ...(needsDisclosure ? { acceptDisclosure: true } : {}),
      });
      resource.setData(data);
      setForm(null);
      setAccepted(false);
      toast({ title: 'AI settings saved' });
    } catch (caught) {
      setError(caught?.message ?? 'AI settings could not be saved.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader
          title="Reply suggestions"
          desc="How AI drafts replies in the inbox"
          action={
            provider.available ? (
              <Badge tone="success">
                {provider.name} · {provider.model}
              </Badge>
            ) : (
              <Badge>Provider not configured</Badge>
            )
          }
        />
        <form className="space-y-4 px-5 pb-5" onSubmit={save}>
          {!provider.available && (
            <p className="rounded-ui bg-surface-2 p-3 text-xs text-muted">
              The AI provider is not configured on this server, so no drafts can be generated yet.
              Settings and knowledge can still be prepared.
            </p>
          )}
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-[13px] font-medium">Suggest replies</p>
              <p className="text-xs text-muted">
                Let your team ask for a draft reply in the inbox.
              </p>
            </div>
            <Toggle
              label="Suggest replies"
              checked={values.enabled}
              onChange={set('enabled')}
              disabled={!canEdit}
            />
          </div>
          {needsDisclosure && (
            <div className="space-y-2 rounded-ui border border-warning/30 bg-warning-subtle p-3">
              <p className="text-[13px] font-medium">Data sharing with the AI provider</p>
              <DisclosureText providerName={provider.name} />
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={accepted}
                  onChange={(event) => setAccepted(event.target.checked)}
                />
                I understand and accept this for my business.
              </label>
            </div>
          )}
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="flex items-center gap-1.5 text-[13px] font-medium">
                AI auto-pilot
                {!autopilotAvailable && <Lock className="size-3.5 text-muted" aria-hidden="true" />}
              </p>
              <p className="text-xs text-muted">
                {values.enabled
                  ? 'Send confident answers to new customer messages automatically.'
                  : 'Turn on reply suggestions first.'}
              </p>
            </div>
            <Toggle
              label="AI auto-pilot"
              checked={Boolean(values.enabled && values.autopilot)}
              onChange={set('autopilot')}
              disabled={!autopilotAvailable}
            />
          </div>
          {values.enabled && knowledge.status === 'ready' && !hasActiveKnowledge && (
            <div
              className="space-y-1 rounded-ui border border-warning/30 bg-warning-subtle p-3 text-xs"
              role="note"
            >
              <p className="text-[13px] font-medium">No knowledge entries yet</p>
              <p className="text-muted">
                Drafts can only cite your knowledge entries and matching products. With no active
                knowledge, answers that do not match a product have no source: suggestions will be
                generic or flagged “Needs a person”, and the auto-pilot will hand over to your team
                instead of sending. Add FAQs and policies in the Knowledge tab, and make sure your
                products are added, so the AI has something to answer from.
              </p>
            </div>
          )}
          {values.enabled && values.autopilot && (
            <div
              className="space-y-1 rounded-ui border border-warning/30 bg-warning-subtle p-3 text-xs"
              role="note"
            >
              <p className="text-[13px] font-medium">How the auto-pilot works</p>
              <ul className="list-disc space-y-0.5 pl-4 text-muted">
                <li>
                  Replies only to a customer’s newest message, within 24 hours, using your knowledge
                  and products.
                </li>
                <li>
                  Sends only when the AI is confident and cites your data. Anything else is marked
                  “Needs reply” for your team.
                </li>
                <li>
                  With no knowledge entries and no matching product, there is no source to cite, so
                  the auto-pilot hands over instead of sending.
                </li>
                <li>
                  At most one reply per customer message, {settingsLimits(usage)}; every reply is
                  labelled “Sent by AI” and recorded in the audit log.
                </li>
                <li>Turning it off takes effect immediately, even for answers being prepared.</li>
              </ul>
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Reply language">
              {(ids) => (
                <Select
                  {...ids}
                  disabled={!canEdit}
                  value={values.replyLanguage}
                  onChange={(event) => set('replyLanguage')(event.target.value)}
                >
                  <option value="match">Match the customer</option>
                  <option value="bn">Bangla</option>
                  <option value="en">English</option>
                </Select>
              )}
            </Field>
            <Field label="Tone">
              {(ids) => (
                <Select
                  {...ids}
                  disabled={!canEdit}
                  value={values.tone}
                  onChange={(event) => set('tone')(event.target.value)}
                >
                  <option value="friendly">Friendly</option>
                  <option value="formal">Formal</option>
                </Select>
              )}
            </Field>
          </div>
          {error && (
            <p className="text-xs text-danger" role="alert">
              {error}
            </p>
          )}
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-muted">
              {usage.status === 'ready' &&
                `${usage.data.usage.used} of ${usage.data.usage.limit} AI requests used today (UTC)${
                  settings.autopilot
                    ? `; auto-pilot sent ${usage.data.usage.autopilotSent} of ${usage.data.usage.autopilotLimit}`
                    : ''
                }.`}
            </span>
            {canEdit ? (
              <Button type="submit" variant="primary" loading={saving} disabled={!form}>
                Save changes
              </Button>
            ) : (
              <Button variant="primary" unavailable="Only the owner can change AI settings">
                Save changes
              </Button>
            )}
          </div>
        </form>
      </Card>
      <div className="space-y-4">
        <SafetyCard />
        {settings.disclosureAccepted && (
          <Card>
            <CardHeader title="What is shared" />
            <div className="px-5 pb-5">
              <DisclosureText providerName={provider.name} />
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}

const EMPTY_ENTRY = { kind: 'faq', title: '', body: '', channelId: '', scoped: false };

function KnowledgeTab({ businessId }) {
  const { toast } = useToast();
  const resource = useResource(`ai:knowledge:${businessId}`, (signal) =>
    getKnowledge(businessId, signal),
  );
  const channels = useResource(`ai:knowledge-pages:${businessId}`, (signal) =>
    getChannels(businessId, signal),
  );
  const pages = channels.status === 'ready' ? (channels.data.channels ?? []) : [];
  const pageName = (id) => pages.find((page) => page.id === id)?.pageName ?? 'One Page';
  const [entry, setEntry] = useState(EMPTY_ENTRY);
  // Only a business with several Pages, or an entry already tied to one, needs the choice.
  const choosePage = pages.length > 1 || entry.scoped;
  const [editingId, setEditingId] = useState(null);
  const [confirmId, setConfirmId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const body = {
        kind: entry.kind,
        title: entry.title.trim(),
        body: entry.body.trim(),
        ...(choosePage ? { channelId: entry.channelId || null } : {}),
      };
      if (editingId) await updateKnowledge(businessId, editingId, body);
      else await createKnowledge(businessId, body);
      setEntry(EMPTY_ENTRY);
      setEditingId(null);
      resource.reload();
      toast({ title: editingId ? 'Entry updated' : 'Entry added' });
    } catch (caught) {
      setError(caught?.message ?? 'The entry could not be saved.');
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(row) {
    try {
      await updateKnowledge(businessId, row.id, { active: !row.active });
      resource.reload();
    } catch (caught) {
      setError(caught?.message ?? 'The entry could not be updated.');
    }
  }

  async function remove(row) {
    try {
      await deleteKnowledge(businessId, row.id);
      setConfirmId(null);
      resource.reload();
      toast({ title: 'Entry deleted', tone: 'info' });
    } catch (caught) {
      setError(caught?.message ?? 'The entry could not be deleted.');
    }
  }

  const entries = resource.status === 'ready' ? resource.data.entries : [];
  return (
    <div className="grid gap-4 lg:grid-cols-5">
      <Card className="lg:col-span-3">
        <CardHeader
          icon={<BookOpen className="text-primary" />}
          title="Business knowledge"
          desc="Plain-text FAQs and policies the AI may use. Only active entries are shared."
        />
        <div className="px-5 pb-5">
          {resource.status === 'loading' && <Skeleton className="h-40" />}
          {resource.status === 'error' && (
            <ErrorState
              body="Knowledge could not be loaded."
              action={<Button onClick={resource.reload}>Try again</Button>}
            />
          )}
          {resource.status === 'ready' && entries.length === 0 && (
            <EmptyState
              title="No knowledge yet"
              body="Add delivery, payment, return and sizing answers so drafts can rely on them."
            />
          )}
          {entries.length > 0 && (
            <ul className="divide-y divide-line" aria-label="Knowledge entries">
              {entries.map((row) => (
                <li key={row.id} className="flex flex-col gap-2 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge>{row.kind === 'faq' ? 'FAQ' : 'Policy'}</Badge>
                    <p className="flex-1 text-[13px] font-medium">{row.title}</p>
                    {row.channelId && <Badge>{pageName(row.channelId)} only</Badge>}
                    {!row.active && <Badge tone="warning">Inactive</Badge>}
                  </div>
                  <p className="text-xs whitespace-pre-wrap text-muted">{row.body}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="xs"
                      variant="ghost"
                      icon={<Pencil />}
                      aria-label={`Edit ${row.title}`}
                      onClick={() => {
                        setEditingId(row.id);
                        setEntry({
                          kind: row.kind,
                          title: row.title,
                          body: row.body,
                          channelId: row.channelId ?? '',
                          scoped: Boolean(row.channelId),
                        });
                      }}
                    >
                      Edit
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      aria-label={`${row.active ? 'Deactivate' : 'Activate'} ${row.title}`}
                      onClick={() => toggleActive(row)}
                    >
                      {row.active ? 'Deactivate' : 'Activate'}
                    </Button>
                    {confirmId === row.id ? (
                      <Button
                        size="xs"
                        variant="danger"
                        aria-label={`Confirm delete ${row.title}`}
                        onClick={() => remove(row)}
                      >
                        Confirm delete
                      </Button>
                    ) : (
                      <Button
                        size="xs"
                        variant="ghost"
                        icon={<Trash2 />}
                        aria-label={`Delete ${row.title}`}
                        onClick={() => setConfirmId(row.id)}
                      >
                        Delete
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>
      <Card className="lg:col-span-2">
        <CardHeader title={editingId ? 'Edit entry' : 'Add entry'} />
        <form className="space-y-3 px-5 pb-5" onSubmit={save}>
          <Field label="Type">
            {(ids) => (
              <Select
                {...ids}
                value={entry.kind}
                onChange={(event) => setEntry({ ...entry, kind: event.target.value })}
              >
                <option value="faq">FAQ</option>
                <option value="policy">Policy</option>
              </Select>
            )}
          </Field>
          {choosePage && (
            <Field label="Used for" hint="Answers for one Page never appear on another.">
              {(ids) => (
                <Select
                  {...ids}
                  value={entry.channelId}
                  onChange={(event) => setEntry({ ...entry, channelId: event.target.value })}
                >
                  <option value="">All Pages and the website</option>
                  {entry.channelId && !pages.some((page) => page.id === entry.channelId) && (
                    <option value={entry.channelId}>One Page</option>
                  )}
                  {pages.map((page) => (
                    <option key={page.id} value={page.id}>
                      {page.pageName}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          )}
          <Field label="Title" hint={`${entry.title.length}/${TITLE_MAX}`}>
            {(ids) => (
              <Input
                {...ids}
                required
                maxLength={TITLE_MAX}
                value={entry.title}
                onChange={(event) => setEntry({ ...entry, title: event.target.value })}
              />
            )}
          </Field>
          <Field label="Answer" hint={`${entry.body.length}/${BODY_MAX}. Plain text only.`}>
            {(ids) => (
              <Textarea
                {...ids}
                required
                rows={6}
                maxLength={BODY_MAX}
                value={entry.body}
                onChange={(event) => setEntry({ ...entry, body: event.target.value })}
              />
            )}
          </Field>
          {error && (
            <p className="text-xs text-danger" role="alert">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            {editingId && (
              <Button
                onClick={() => {
                  setEditingId(null);
                  setEntry(EMPTY_ENTRY);
                }}
              >
                Cancel
              </Button>
            )}
            <Button
              type="submit"
              variant="primary"
              loading={saving}
              disabled={!entry.title.trim() || !entry.body.trim()}
            >
              {editingId ? 'Save entry' : 'Add entry'}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}

function TestTab({ businessId }) {
  const [message, setMessage] = useState('');
  const [state, setState] = useState({ status: 'idle' });

  async function run(event) {
    event.preventDefault();
    setState({ status: 'loading' });
    try {
      const { suggestion } = await testAiReply(businessId, message.trim());
      setState({ status: 'ready', suggestion });
    } catch (error) {
      setState({ status: 'error', message: aiErrorMessage(error) });
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader
          icon={<FlaskConical className="text-primary" />}
          title="Test a reply"
          desc="Type a made-up customer message to see a draft from your knowledge and products."
        />
        <form className="space-y-3 px-5 pb-5" onSubmit={run}>
          <Field label="Customer message" hint="Use synthetic text, not a real customer’s message.">
            {(ids) => (
              <Textarea
                {...ids}
                rows={3}
                maxLength={TEST_MAX}
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                placeholder="Panjabi ta koto taka? Dhaka te delivery koydin lage?"
              />
            )}
          </Field>
          <div className="flex justify-end">
            <Button
              type="submit"
              variant="primary"
              icon={<Sparkles />}
              loading={state.status === 'loading'}
              disabled={!message.trim()}
            >
              Draft a test reply
            </Button>
          </div>
          {state.status === 'loading' && (
            <p className="text-xs text-muted" role="status">
              Drafting…
            </p>
          )}
          {state.status === 'error' && (
            <p className="text-xs text-danger" role="alert">
              {state.message}
            </p>
          )}
          {state.status === 'ready' && (
            <div className="rounded-ui border border-line bg-surface-2 p-3">
              <SuggestionView suggestion={state.suggestion} />
            </div>
          )}
        </form>
      </Card>
      <SafetyCard />
    </div>
  );
}

const ASK_MAX = 500;
const ASK_EXAMPLES = [
  'Which products are out of stock?',
  'What should I restock first?',
  'How many units do I have in each category?',
];

function AskTab({ businessId }) {
  const [question, setQuestion] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [answers, setAnswers] = useState([]);

  async function ask(event) {
    event.preventDefault();
    const text = question.trim();
    if (!text || pending) return;
    setPending(true);
    setError('');
    try {
      const { answer } = await askInventoryAssistant(businessId, text);
      setAnswers((rows) => [{ id: `${Date.now()}`, question: text, answer }, ...rows].slice(0, 10));
      setQuestion('');
    } catch (caught) {
      setError(aiErrorMessage(caught).replace('Reply yourself or try again.', 'Try again.'));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        <Card>
          <CardHeader
            icon={<MessageCircleQuestion className="text-primary" />}
            title="Ask about your inventory"
            desc="Answers use your current products and stock only. The AI cannot change anything."
          />
          <form className="space-y-3 px-5 pb-5" onSubmit={ask}>
            <Field label="Your question">
              {(ids) => (
                <Textarea
                  {...ids}
                  rows={2}
                  maxLength={ASK_MAX}
                  value={question}
                  onChange={(event) => setQuestion(event.target.value)}
                  placeholder="Kon product gulo shesh hoye jacche?"
                />
              )}
            </Field>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {ASK_EXAMPLES.map((example) => (
                  <Button
                    key={example}
                    type="button"
                    size="xs"
                    variant="secondary"
                    onClick={() => setQuestion(example)}
                  >
                    {example}
                  </Button>
                ))}
              </div>
              <Button
                type="submit"
                variant="primary"
                icon={<Sparkles />}
                loading={pending}
                disabled={!question.trim()}
              >
                Ask AI
              </Button>
            </div>
            {pending && (
              <p className="text-xs text-muted" role="status">
                Checking your inventory…
              </p>
            )}
            {error && (
              <p className="text-xs text-danger" role="alert">
                {error}
              </p>
            )}
          </form>
        </Card>
        {answers.length > 0 && (
          <ul className="space-y-3" aria-label="AI answers">
            {answers.map((row) => (
              <li key={row.id}>
                <Card className="space-y-2 p-4">
                  <p className="text-xs font-medium text-muted">{row.question}</p>
                  <SuggestionView
                    suggestion={row.answer}
                    label="AI answer: check important figures"
                  />
                </Card>
              </li>
            ))}
          </ul>
        )}
      </div>
      <InventoryAlerts businessId={businessId} />
    </div>
  );
}

export default function AiPage() {
  const { business, role } = useBusiness();
  const isOwner = role === 'owner';
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'settings';
  const setTab = (value) => setParams({ tab: value }, { replace: true });
  const options = isOwner
    ? [
        { value: 'settings', label: 'Settings' },
        { value: 'knowledge', label: 'Knowledge' },
        { value: 'test', label: 'Test reply' },
        { value: 'ask', label: 'Ask AI' },
      ]
    : [
        { value: 'settings', label: 'Settings' },
        { value: 'ask', label: 'Ask AI' },
      ];
  const current = options.some((option) => option.value === tab) ? tab : 'settings';
  return (
    <>
      <PageHeader
        title="AI Assistant"
        desc={
          isOwner
            ? 'Turn on reply suggestions, teach the AI your policies, test drafts and review business performance.'
            : 'Ask about your business or check inbox settings. Only the owner can change settings.'
        }
      />
      <Tabs
        label="AI Assistant sections"
        value={current}
        onChange={setTab}
        controls="ai-panel"
        options={options}
        className="mb-4"
      />
      <div id="ai-panel" role="tabpanel">
        {current === 'settings' && <SettingsTab businessId={business.id} canEdit={isOwner} />}
        {current === 'knowledge' && <KnowledgeTab businessId={business.id} />}
        {current === 'test' && <TestTab businessId={business.id} />}
        {current === 'ask' && (
          <Copilot
            key={business.id + ':' + role + ':' + params.get('context')}
            businessId={business.id}
            role={role}
            context={params.get('context')}
          >
            {isOwner && <AskTab businessId={business.id} />}
          </Copilot>
        )}
      </div>
    </>
  );
}
