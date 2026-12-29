import { Check, Copy, Link2, X } from 'lucide-react';
import { useState } from 'react';
import { describeAuthError } from '../auth/authErrors.js';
import { FormAlert } from '../auth/FormAlert.jsx';
import { formatDate } from '../../shared/lib/format.js';
import { useResource } from '../../shared/lib/useResource.js';
import { Badge } from '../../shared/ui/Badge.jsx';
import { Button } from '../../shared/ui/Button.jsx';
import { Card } from '../../shared/ui/Card.jsx';
import { Modal } from '../../shared/ui/Dialog.jsx';
import { Field, Select, Toggle } from '../../shared/ui/form.jsx';
import { EmptyState, ErrorState, Skeleton } from '../../shared/ui/states.jsx';
import { useToast } from '../../shared/ui/Toast.jsx';
import {
  linkPage,
  listPageLinks,
  reverifyPageLink,
  storePath,
  unlinkPage,
  updatePageLink,
} from './storefrontApi.js';

const STATES = {
  active: { label: 'Promoting', tone: 'success' },
  expired: { label: 'Check needed', tone: 'warning' },
  page_disconnected: { label: 'Page disconnected', tone: 'danger' },
  rights_lost: { label: 'Owner rights changed', tone: 'danger' },
  revoked: { label: 'Removed', tone: 'neutral' },
};

const STATE_HELP = {
  expired: 'Check the Page again to keep promoting the store.',
  page_disconnected: 'Reconnect the Page in Integrations, then check it again.',
  rights_lost: 'Whoever connected this Page is no longer an owner of both businesses.',
};

function ConnectPage({ businessId, data, onLinked }) {
  const { toast } = useToast();
  const [channelId, setChannelId] = useState('');
  const [collectionId, setCollectionId] = useState('');
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const choices = data.eligible;

  async function send(previewOnly) {
    setPending(true);
    setError('');
    try {
      const result = await linkPage(businessId, {
        channelId,
        defaultCollectionId: collectionId || null,
        preview: previewOnly,
      });
      if (previewOnly) setPreview(result.preview);
      else {
        toast({ title: `${result.link.pageName} now promotes this store` });
        setChannelId('');
        setPreview(null);
        onLinked();
      }
    } catch (e) {
      setError(describeAuthError(e).message);
    }
    setPending(false);
  }

  return (
    <Card className="flex flex-col gap-4 p-5">
      <div>
        <h2 className="font-head text-[17px] leading-snug font-semibold">Connect a Page</h2>
        <p className="mt-1 text-[13px] text-muted">
          Pages you own through any of your businesses can send shoppers here. Their Messenger
          inbox, conversations and products stay where they are.
        </p>
      </div>
      {error && <FormAlert message={error} />}
      {choices.length === 0 ? (
        <p className="text-[13px] text-muted">
          No other Pages are available. Connect a Page in Integrations first, in this business or
          another business you own.
        </p>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Page">
              {(ids) => (
                <Select
                  {...ids}
                  value={channelId}
                  onChange={(e) => {
                    setChannelId(e.target.value);
                    setPreview(null);
                  }}
                >
                  <option value="">Choose a Page</option>
                  {choices.map((c) => (
                    <option key={c.channelId} value={c.channelId} disabled={c.linkedElsewhere}>
                      {`${c.pageName} (${c.business.name})${c.linkedElsewhere ? ', promotes another store' : ''}`}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Opens on" optional hint="Where shoppers from this Page land first.">
              {(ids) => (
                <Select
                  {...ids}
                  value={collectionId}
                  onChange={(e) => setCollectionId(e.target.value)}
                >
                  <option value="">Store home</option>
                  {data.collections.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
          {preview && (
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[13px]" role="status">
              {preview.checks.map((c) => (
                <li key={c.key} className="flex items-start gap-2">
                  {c.ok ? (
                    <Check className="mt-0.5 size-4 shrink-0 text-success" aria-label="Passed" />
                  ) : (
                    <X className="mt-0.5 size-4 shrink-0 text-danger" aria-label="Failed" />
                  )}
                  <span>{c.label}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-2">
            <Button disabled={!channelId} loading={pending && !preview} onClick={() => send(true)}>
              Check Page
            </Button>
            <Button
              variant="primary"
              disabled={!preview?.ok}
              loading={pending && Boolean(preview)}
              onClick={() => send(false)}
            >
              Connect Page
            </Button>
          </div>
        </>
      )}
    </Card>
  );
}

/** The share link a Page posts: the store with the Page's referral key (Commerce 2.2 E01B). */
const shareUrl = (slug, ref) => `${window.location.origin}${storePath(slug)}?ref=${ref}`;

function LinkRow({ businessId, link, collections, canManage, onChanged, storeSlug }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState('');
  const [confirming, setConfirming] = useState(false);
  const state = STATES[link.state] ?? STATES.revoked;

  async function run(kind, action, message) {
    setBusy(kind);
    try {
      await action();
      toast({ title: message });
      onChanged();
    } catch (e) {
      toast({ title: describeAuthError(e).message, tone: 'error' });
    }
    setBusy('');
  }

  return (
    <li className="flex flex-col gap-3 border-t border-line px-5 py-4 first:border-t-0 md:flex-row md:items-center">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] font-semibold">{link.pageName}</span>
          <Badge tone={state.tone} dot>
            {state.label}
          </Badge>
        </div>
        <p className="mt-0.5 text-xs text-muted">
          {link.sameBusiness ? 'Connected in this business' : `Connected in ${link.business.name}`}
          {link.status === 'active' && `, checked until ${formatDate(link.rightsExpiresAt)}`}
        </p>
        {STATE_HELP[link.state] && (
          <p className="mt-1 text-xs text-warning">{STATE_HELP[link.state]}</p>
        )}
        {link.status === 'active' && (
          <div className="mt-3 flex items-start gap-3">
            <Toggle
              label={`Recommend the whole store on ${link.pageName}`}
              checked={Boolean(link.aiWholeStore)}
              disabled={!canManage || busy !== ''}
              onChange={(value) =>
                run(
                  'ai',
                  () => updatePageLink(businessId, link.id, { aiWholeStore: value }),
                  value
                    ? `AI replies on ${link.pageName} can recommend the whole store`
                    : `AI replies on ${link.pageName} use only its promoted items`,
                )
              }
            />
            <p className="text-xs text-muted">
              <span className="block font-medium text-fg">Recommend the whole store</span>
              {link.aiWholeStore
                ? 'AI replies in this Page’s Messenger can recommend everything published in the store.'
                : `AI replies in this Page’s Messenger use only the items promoted on it. If none are chosen, they use the products of ${link.business.name}.`}
            </p>
          </div>
        )}
      </div>
      {link.state === 'active' && storeSlug && link.ref && (
        <Button
          size="sm"
          aria-label={`Copy share link for ${link.pageName}`}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(shareUrl(storeSlug, link.ref));
              toast({ title: `Share link for ${link.pageName} copied` });
            } catch {
              toast({ title: 'Copy failed. Copy the link from the address shown.', tone: 'error' });
            }
          }}
        >
          <Copy aria-hidden="true" />
          Copy share link
        </Button>
      )}
      {link.status === 'active' && canManage && (
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Opens on" className="w-44">
            {(ids) => (
              <Select
                {...ids}
                value={link.defaultCollection?.id ?? ''}
                disabled={busy !== ''}
                onChange={(e) =>
                  run(
                    'collection',
                    () =>
                      updatePageLink(businessId, link.id, {
                        defaultCollectionId: e.target.value || null,
                      }),
                    'Landing page saved',
                  )
                }
              >
                <option value="">Store home</option>
                {collections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Button
            size="sm"
            loading={busy === 'verify'}
            onClick={() =>
              run('verify', () => reverifyPageLink(businessId, link.id), 'Page checked')
            }
          >
            Check again
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setConfirming(true)}>
            Remove
          </Button>
        </div>
      )}
      {link.status === 'active' && !canManage && link.defaultCollection && (
        <p className="text-xs text-muted">{`Opens on ${link.defaultCollection.name}`}</p>
      )}
      {confirming && (
        <Modal
          open
          onClose={() => setConfirming(false)}
          title={`Remove ${link.pageName}?`}
          footer={
            <>
              <Button onClick={() => setConfirming(false)}>Cancel</Button>
              <Button
                variant="danger"
                loading={busy === 'remove'}
                onClick={() =>
                  run(
                    'remove',
                    () => unlinkPage(businessId, link.id),
                    `${link.pageName} removed`,
                  ).then(() => setConfirming(false))
                }
              >
                Remove Page
              </Button>
            </>
          }
        >
          <p className="text-[13px]">
            The Page stops promoting this store. Its Messenger inbox and history are not affected,
            and items stay on the website.
          </p>
        </Modal>
      )}
    </li>
  );
}

/** Facebook Pages that promote this store: connect, landing collection, re-check, remove. */
export function PagesPanel({ businessId, canManage, storeSlug = null }) {
  const resource = useResource(`store-pages:${businessId}`, (s) => listPageLinks(businessId, s));

  if (resource.status === 'loading') {
    return (
      <Card>
        <Skeleton className="m-5 h-40" />
      </Card>
    );
  }
  if (resource.status === 'error') {
    return (
      <Card>
        <ErrorState
          body="Pages couldn't be loaded."
          action={<Button onClick={resource.reload}>Try again</Button>}
        />
      </Card>
    );
  }
  const data = resource.data;
  return (
    <div className="flex flex-col gap-5">
      <Card className="overflow-hidden">
        {data.links.length === 0 ? (
          <EmptyState
            icon={<Link2 />}
            title="No Pages promote this store yet"
            body={
              canManage
                ? 'Connect your Facebook Pages so each one can send shoppers to this website.'
                : 'An owner can connect Facebook Pages to this store.'
            }
          />
        ) : (
          <ul className="m-0 list-none p-0" aria-label="Pages connected to this store">
            {data.links.map((link) => (
              <LinkRow
                key={link.id}
                businessId={businessId}
                link={link}
                collections={data.collections}
                canManage={canManage}
                storeSlug={storeSlug}
                onChanged={resource.reload}
              />
            ))}
          </ul>
        )}
      </Card>
      {canManage && <ConnectPage businessId={businessId} data={data} onLinked={resource.reload} />}
    </div>
  );
}
