import {
  CheckCheck,
  ChevronLeft,
  Inbox as InboxIcon,
  RefreshCw,
  SendHorizontal,
  Unplug,
} from 'lucide-react';
import { io } from 'socket.io-client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useBusiness } from '../../app/businessContext.js';
import { useResource } from '../../shared/lib/useResource.js';
import { formatTime, timeAgo } from '../../shared/lib/format.js';
import { cn } from '../../shared/lib/cn.js';
import { Button } from '../../shared/ui/Button.jsx';
import { Card, PageHeader } from '../../shared/ui/Card.jsx';
import { Badge } from '../../shared/ui/Badge.jsx';
import { EmptyState, ErrorState, Skeleton } from '../../shared/ui/states.jsx';
import { SearchInput } from '../../shared/ui/form.jsx';
import { MessengerMark } from '../../shared/ui/brand.jsx';
import { Tabs } from '../../shared/ui/Tabs.jsx';
import {
  acknowledgeUnknownDelivery,
  disconnectChannel,
  getChannels,
  getConversations,
  getMessages,
  sendMessage,
  setChannelScanMode,
  setConversationStatus,
  syncChannel,
} from './messengerApi.js';
import { useConnectFacebook } from '../integrations/useConnectFacebook.js';
import { apiRequest } from '../../lib/apiClient.js';
import { AiSuggestionPanel } from '../ai/AiSuggestionPanel.jsx';
import { useAiDrafts } from '../ai/useAiDrafts.js';
import { getAiSettings } from '../ai/aiApi.js';
import { ContactInbox } from './ContactInbox.jsx';
import { WebChatInbox } from './WebChatInbox.jsx';

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'unread', label: 'Unread' },
  { value: 'pending', label: 'Pending' },
  { value: 'resolved', label: 'Resolved' },
];

/** Why the AI auto-pilot left a conversation for a person, in plain words. */
const HANDOFF_REASONS = {
  not_confident: 'the AI was not confident enough to answer',
  no_source:
    'the AI had no source to cite — add knowledge entries (AI Assistant → Knowledge) or products so it can answer from your business data',
  ai_error: 'the AI could not draft an answer',
  window_closed: 'the 24-hour reply window had closed',
  daily_limit: 'the daily auto-pilot limit was reached',
  conversation_limit: 'the auto-pilot limit for this conversation was reached',
  turned_off: 'the auto-pilot was turned off while drafting',
  superseded: 'a newer message arrived while drafting',
  send_failed: 'the automatic reply could not be sent',
  delivery_unknown: 'Meta did not confirm the automatic reply',
};

function MessengerSetup({ businessId, setupAvailable, oauthAvailable, role, onConnected }) {
  const owner = role === 'owner';
  const facebook = useConnectFacebook(businessId);
  let body;
  if (oauthAvailable) {
    body = owner
      ? 'Sign in with Facebook and choose the Page this business replies from. Its token is encrypted on the server and never sent to the browser.'
      : 'This business has no connected Facebook Page yet.';
  } else if (setupAvailable) {
    body =
      'The configured test Page can be connected locally. This command checks that the account is an active owner of this business and encrypts the token before saving it.';
  } else {
    body =
      'Facebook login is not configured. Add the Meta app settings and token encryption key to backend/.env, or the local test Page settings for the development command.';
  }
  return (
    <Card className="mx-auto mt-6 max-w-2xl p-6">
      <EmptyState
        icon={<MessengerMark className="size-6" />}
        title="Connect a Facebook Page"
        body={body}
      />
      {oauthAvailable && owner && (
        <div className="flex flex-col items-center gap-2">
          <Button variant="primary" loading={facebook.starting} onClick={facebook.connect}>
            Connect with Facebook
          </Button>
          {facebook.error && (
            <p role="alert" className="text-xs text-danger">
              {facebook.error.message}
            </p>
          )}
        </div>
      )}
      {!oauthAvailable && setupAvailable && owner && (
        <div className="mt-4 rounded-ui bg-surface-2 p-4">
          <p className="text-sm font-medium">Run from the repository root</p>
          <code className="mt-2 block break-all text-xs">
            npm run messenger:connect -w backend -- --business-id {businessId} --owner-email
            YOUR_ACCOUNT_EMAIL
          </code>
          <p className="mt-2 text-xs text-muted">
            Keep the Page token in backend/.env. This app never sends it to the browser.
          </p>
          <Button className="mt-3" size="sm" onClick={onConnected}>
            Refresh connection status
          </Button>
        </div>
      )}
      {!owner && (
        <p className="mt-3 text-center text-xs text-muted">
          Ask this business’s owner to connect its Facebook Page.
        </p>
      )}
    </Card>
  );
}

function MessageBubble({ message }) {
  const outgoing = message.direction === 'outbound';
  return (
    <li className={cn('flex flex-col', outgoing ? 'items-end' : 'items-start')}>
      <p
        className={cn(
          'max-w-[82%] whitespace-pre-wrap rounded-2xl px-3.5 py-2 text-sm leading-relaxed',
          outgoing ? 'rounded-br-md bg-primary text-primary-fg' : 'rounded-bl-md bg-surface-2',
        )}
      >
        {message.text}
      </p>
      <span className="mt-1 flex items-center gap-1.5 text-[11px] text-muted">
        <time dateTime={message.sentAt}>{formatTime(message.sentAt)}</time>
        {outgoing && message.deliveryStatus === 'accepted' && '· Sent to Facebook'}
        {outgoing && message.deliveryStatus === 'delivered' && '· Delivered'}
        {outgoing && message.deliveryStatus === 'read' && '· Seen'}
        {outgoing &&
          message.deliveryStatus === 'unknown' &&
          (message.unknownReviewedAt
            ? '· Delivery unknown; checked in Meta'
            : '· Delivery unknown; do not resend yet')}
        {outgoing && message.deliveryStatus === 'failed' && '· Failed'}
        {outgoing && message.sentBy === 'ai' && (
          <Badge tone="info" className="ml-1">
            Sent by AI auto-pilot
          </Badge>
        )}
      </span>
    </li>
  );
}

function MessengerInbox() {
  const { business, role } = useBusiness();
  const [searchParams, setSearchParams] = useSearchParams();
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState('');
  const replyRef = useRef(null);
  const aiDrafts = useAiDrafts();
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [savingScanMode, setSavingScanMode] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [realtimeStatus, setRealtimeStatus] = useState('connecting');
  const [acknowledgingUnknown, setAcknowledgingUnknown] = useState(false);
  const canManage = ['owner', 'manager'].includes(role);
  const canReply = ['owner', 'manager', 'agent'].includes(role);
  const aiSettings = useResource(canReply ? `ai:settings:${business.id}` : null, (signal) =>
    getAiSettings(business.id, signal),
  );
  const autopilotOn =
    aiSettings.status === 'ready' &&
    aiSettings.data.settings.enabled &&
    aiSettings.data.settings.autopilot;
  const channels = useResource(`messenger:channels:${business.id}`, (signal) =>
    getChannels(business.id, signal),
  );
  const conversations = useResource(
    `messenger:conversations:${business.id}:${filter}:${search}`,
    (signal) => getConversations(business.id, { status: filter, search: search.trim() }, signal),
  );
  const rows = useMemo(
    () => (conversations.status === 'ready' ? conversations.data.conversations : []),
    [conversations.status, conversations.data],
  );
  const reloadConversations = conversations.reload;
  const selectedId = searchParams.get('c');
  const selected = rows.find((row) => row.id === selectedId);
  const messages = useResource(
    selected ? `messenger:messages:${business.id}:${selected.id}` : null,
    (signal) => getMessages(business.id, selected.id, signal),
  );
  const reloadMessages = messages.reload;
  const channelList = channels.status === 'ready' ? channels.data.channels : [];
  const connected = channelList.filter((channel) => channel.status === 'connected');
  const reloadChannels = channels.reload;
  // Pages saved before scan modes existed report no scanMode; the server default is auto.
  const scanModes = connected.map((channel) => channel.scanMode ?? 'auto');
  const scanMode =
    scanModes.length === 0 || scanModes.every((mode) => mode === 'auto')
      ? 'auto'
      : scanModes.every((mode) => mode === 'manual')
        ? 'manual'
        : 'mixed';
  const lastSyncedAt = connected
    .map((channel) => channel.lastSyncedAt)
    .filter(Boolean)
    .sort()
    .at(-1);
  const selectedIdRef = useRef(selectedId);

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  useEffect(() => {
    if (connected.length === 0) return undefined;

    const socket = io({ withCredentials: true, transports: ['websocket'] });
    let retryTimer;
    let attempts = 0;
    let stopped = false;
    // The handshake uses the short-lived access cookie. When the server refuses it (expired after
    // a disconnect) or drops the socket, Socket.IO stops retrying; renew the session through the
    // API client's refresh flow, then reconnect with a bounded backoff.
    const scheduleReconnect = () => {
      if (stopped || retryTimer || socket.active) return;
      const delay = Math.min(30_000, 2_000 * 2 ** attempts);
      attempts += 1;
      retryTimer = setTimeout(async () => {
        retryTimer = undefined;
        await apiRequest('/auth/me').catch(() => {});
        if (!stopped && !socket.connected) socket.connect();
      }, delay);
    };
    socket.on('connect', () => {
      attempts = 0;
      setRealtimeStatus('connecting');
      socket.emit('business:join', { businessId: business.id }, (result) => {
        if (!result?.ok || !socket.connected) {
          setRealtimeStatus('offline');
          return;
        }
        setRealtimeStatus('connected');
        reloadConversations();
        reloadMessages();
      });
    });
    socket.on('connect_error', () => {
      setRealtimeStatus('offline');
      scheduleReconnect();
    });
    socket.on('disconnect', () => {
      setRealtimeStatus('offline');
      scheduleReconnect();
    });
    socket.on('inbox:updated', (event) => {
      if (event?.businessId !== business.id) return;
      reloadConversations();
      if (event.conversationId === selectedIdRef.current) reloadMessages();
    });
    return () => {
      stopped = true;
      clearTimeout(retryTimer);
      socket.disconnect();
    };
  }, [business.id, connected.length, reloadConversations, reloadMessages]);

  // Fallback while live updates are down: REST is the source of truth, so reload periodically
  // and whenever the tab becomes visible again.
  const liveDown = connected.length > 0 && realtimeStatus !== 'connected';
  useEffect(() => {
    if (!liveDown) return undefined;
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      reloadConversations();
      reloadMessages();
    };
    const timer = setInterval(refresh, 20_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [liveDown, reloadConversations, reloadMessages]);

  // In auto scan mode the server imports new Messenger messages every few seconds while an inbox
  // is open. Live updates normally announce them; this slower reload covers a dropped socket, so
  // arrivals still appear without pressing Sync now.
  const autoScanOn = scanModes.includes('auto');
  useEffect(() => {
    if (!autoScanOn) return undefined;
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      reloadChannels();
      reloadConversations();
      reloadMessages();
    }, 30_000);
    return () => clearInterval(timer);
  }, [autoScanOn, reloadChannels, reloadConversations, reloadMessages]);

  useEffect(() => {
    if (rows.length === 0) {
      if (selectedId) setSearchParams({}, { replace: true });
      return;
    }
    if (!rows.some((row) => row.id === selectedId)) {
      setSearchParams({ c: rows[0].id }, { replace: true });
    }
  }, [rows, selectedId, setSearchParams]);

  useEffect(() => {
    if (selected?.unreadCount > 0 && messages.status === 'ready') reloadConversations();
  }, [selected?.unreadCount, messages.status, reloadConversations]);

  const messageRows = useMemo(
    () => (messages.status === 'ready' ? messages.data.messages : []),
    [messages.status, messages.data],
  );
  const displayedRealtimeStatus = connected.length === 0 ? 'offline' : realtimeStatus;
  // Only unreviewed unknown (or stale pending) replies warn. The review is saved on the
  // server, so once checked in Meta the banner stays gone across reloads and devices.
  // Stale pending replies are included by the server's hasUnknownDelivery flag.
  const isUnreviewedUnknown = (message) =>
    message.direction === 'outbound' &&
    !message.unknownReviewedAt &&
    message.deliveryStatus === 'unknown';
  const unknownMessage = messageRows.find(isUnreviewedUnknown);
  const unknownDeliveryNeedsReview = Boolean(selected?.hasUnknownDelivery || unknownMessage);

  async function doSync() {
    setSyncing(true);
    setError('');
    try {
      for (const channel of connected) await syncChannel(business.id, channel.id);
      conversations.reload();
      channels.reload();
      // The open thread must show what the sync just imported, without a page reload. This
      // also picks up an auto-pilot hand-over (Needs reply) once its run has finished.
      messages.reload();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSyncing(false);
    }
  }

  async function changeScanMode(mode) {
    if (savingScanMode || mode === scanMode) return;
    setSavingScanMode(true);
    setError('');
    try {
      for (const channel of connected) {
        if ((channel.scanMode ?? 'auto') !== mode) {
          await setChannelScanMode(business.id, channel.id, mode);
        }
      }
      if (mode === 'auto') {
        // Scan once right away so switching to auto shows new messages immediately instead
        // of waiting for the server worker's next minute tick. Best effort: if this sync is
        // rate-limited or Meta is unavailable, the worker still scans within a minute.
        for (const channel of connected) {
          await syncChannel(business.id, channel.id).catch(() => {});
        }
        conversations.reload();
        messages.reload();
      }
      channels.reload();
    } catch (requestError) {
      setError(requestError.message);
      channels.reload();
    } finally {
      setSavingScanMode(false);
    }
  }

  async function doDisconnect(channel) {
    if (
      !globalThis.confirm(`Disconnect ${channel.pageName}? Existing message history will remain.`)
    )
      return;
    setActionBusy(true);
    setError('');
    try {
      await disconnectChannel(business.id, channel.id);
      channels.reload();
      conversations.reload();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setActionBusy(false);
    }
  }

  async function acknowledgeUnknown() {
    if (!selected || acknowledgingUnknown) return;
    setAcknowledgingUnknown(true);
    setError('');
    try {
      await acknowledgeUnknownDelivery(business.id, selected.id);
      conversations.reload();
      messages.reload();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setAcknowledgingUnknown(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    if (!selected || !draft.trim() || sending) return;
    setSending(true);
    setError('');
    try {
      await sendMessage(business.id, selected.id, {
        text: draft.trim(),
        clientRequestId: globalThis.crypto.randomUUID(),
      });
      setDraft('');
      messages.reload();
      conversations.reload();
    } catch (requestError) {
      setError(requestError.message);
      messages.reload();
      conversations.reload();
    } finally {
      setSending(false);
    }
  }

  async function changeStatus(status) {
    if (!selected) return;
    setActionBusy(true);
    setError('');
    try {
      await setConversationStatus(business.id, selected.id, status);
      conversations.reload();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setActionBusy(false);
    }
  }

  async function refreshConnection() {
    channels.reload();
    conversations.reload();
  }

  if (channels.status === 'loading') {
    return (
      <div className="mx-auto max-w-[1400px] px-4 py-6 md:px-8" aria-busy="true">
        <PageHeader title="Unified Inbox" desc="Facebook Messenger conversations." />
        <Skeleton className="h-[520px]" />
      </div>
    );
  }
  if (channels.status === 'error') {
    return (
      <div className="mx-auto max-w-[1400px] px-4 py-6 md:px-8">
        <PageHeader title="Unified Inbox" desc="Facebook Messenger conversations." />
        <Card>
          <ErrorState
            body="Messenger connection status couldn't be loaded."
            action={<Button onClick={channels.reload}>Try again</Button>}
          />
        </Card>
      </div>
    );
  }

  if (connected.length === 0) {
    return (
      <div className="mx-auto max-w-[1400px] px-4 py-6 md:px-8">
        <PageHeader title="Unified Inbox" desc="Facebook Messenger conversations." />
        {channelList.some((channel) => channel.status === 'invalid') && (
          <Card className="mx-auto mt-6 max-w-2xl p-4 text-sm text-danger">
            Meta rejected the saved Page connection. The owner needs to connect the Page again.
          </Card>
        )}
        <MessengerSetup
          businessId={business.id}
          setupAvailable={channels.data.setupAvailable}
          oauthAvailable={Boolean(channels.data.oauthAvailable)}
          role={role}
          onConnected={refreshConnection}
        />
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-[520px] flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-surface px-4 py-3 md:px-6">
        <div className="flex items-center gap-2">
          <MessengerMark className="size-5" />
          <div>
            <h1 className="font-head text-title font-semibold">Unified Inbox</h1>
            <p className="text-xs text-muted">
              {connected.map((channel) => channel.pageName).join(', ')} ·{' '}
              {autopilotOn && (
                <>
                  <Badge tone="info">AI auto-pilot on</Badge> ·{' '}
                </>
              )}
              {scanMode === 'auto'
                ? 'Auto scan on · checks Messenger every 10 seconds'
                : scanMode === 'manual'
                  ? 'Manual sync'
                  : 'Mixed scan modes'}
              {lastSyncedAt ? ` · last synced ${timeAgo(lastSyncedAt)}` : ''} ·{' '}
              <span aria-live="polite">
                {displayedRealtimeStatus === 'connected'
                  ? 'Live updates on'
                  : displayedRealtimeStatus === 'connecting'
                    ? 'Connecting live updates'
                    : 'Live updates reconnecting; checking every 20 s'}
              </span>
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canManage && (
            <div
              role="group"
              aria-label="Messenger scan mode"
              className="flex rounded-full border-[1.5px] border-line-strong p-0.5"
            >
              {[
                { value: 'auto', label: 'Auto scan' },
                { value: 'manual', label: 'Manual scan' },
              ].map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={scanMode === option.value}
                  disabled={savingScanMode}
                  onClick={() => changeScanMode(option.value)}
                  className={cn(
                    'h-7 rounded-full px-3 text-xs font-bold whitespace-nowrap transition-colors disabled:opacity-50',
                    scanMode === option.value
                      ? 'bg-tab text-tab-fg'
                      : 'text-fg hover:bg-primary-subtle hover:text-primary',
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
          )}
          {canManage && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={syncing}
              icon={<RefreshCw className={cn(syncing && 'animate-spin')} />}
              onClick={doSync}
            >
              {syncing ? 'Syncing' : 'Sync now'}
            </Button>
          )}
          {role === 'owner' &&
            connected.map((channel) => (
              <Button
                key={channel.id}
                size="sm"
                variant="secondary"
                disabled={actionBusy}
                icon={<Unplug />}
                onClick={() => doDisconnect(channel)}
              >
                Disconnect
              </Button>
            ))}
        </div>
      </div>

      {error && (
        <div className="border-b border-danger/20 bg-danger-subtle px-4 py-2 text-sm text-danger">
          {error}
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        <aside
          className={cn(
            'flex w-full shrink-0 flex-col border-r border-line bg-surface md:w-[320px]',
            selected && 'hidden md:flex',
          )}
          aria-label="Conversation list"
        >
          <div className="space-y-3 border-b border-line px-4 pt-4">
            <SearchInput
              value={search}
              onChange={setSearch}
              label="Search conversations"
              placeholder="Search name or message"
            />
            <Tabs
              label="Conversation filter"
              value={filter}
              onChange={(value) => {
                setFilter(value);
                setSearchParams({}, { replace: true });
              }}
              controls="messenger-conversation-list"
              options={FILTERS}
              className="gap-3"
            />
          </div>
          {conversations.status === 'loading' && <Skeleton className="m-3 h-40" />}
          {conversations.status === 'error' && (
            <ErrorState
              body="Conversations couldn't be loaded."
              action={<Button onClick={conversations.reload}>Try again</Button>}
            />
          )}
          {conversations.status === 'ready' && (
            <ul
              id="messenger-conversation-list"
              className="quiet-scroll min-h-0 flex-1 overflow-y-auto p-2"
              aria-label="Conversations"
            >
              {rows.map((conversation) => (
                <li key={conversation.id}>
                  <button
                    type="button"
                    onClick={() => setSearchParams({ c: conversation.id })}
                    aria-current={conversation.id === selectedId || undefined}
                    className={cn(
                      'flex w-full items-start gap-3 rounded-ui px-3 py-3 text-left hover:bg-surface-2',
                      conversation.id === selectedId && 'bg-primary-subtle',
                    )}
                  >
                    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary-subtle text-sm font-semibold text-primary">
                      {conversation.contactName.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-medium">
                          {conversation.contactName}
                        </span>
                        {conversation.lastMessageAt && (
                          <span className="shrink-0 text-[11px] text-muted">
                            {timeAgo(conversation.lastMessageAt)}
                          </span>
                        )}
                      </span>
                      <span className="mt-1 flex items-center justify-between gap-2">
                        <span className="truncate text-xs text-muted">
                          {conversation.latestText}
                        </span>
                        {conversation.unreadCount > 0 && (
                          <Badge tone="info">{conversation.unreadCount}</Badge>
                        )}
                      </span>
                      <span className="mt-1 block text-[11px] capitalize text-muted">
                        {conversation.status}
                        {conversation.autopilotHandoff && (
                          <Badge tone="warning" className="ml-2 normal-case">
                            Needs reply
                          </Badge>
                        )}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
              {rows.length === 0 && (
                <li>
                  <EmptyState
                    icon={<InboxIcon />}
                    title="No conversations"
                    body={
                      scanMode === 'manual'
                        ? 'Run a manual sync to fetch conversations from the connected Page.'
                        : 'Auto scan checks Messenger every 10 seconds; new conversations will appear here. You can also press Sync now.'
                    }
                    headingLevel="h2"
                  />
                </li>
              )}
            </ul>
          )}
        </aside>

        <section
          aria-label="Conversation"
          className={cn('min-w-0 flex-1 flex-col bg-bg', selected ? 'flex' : 'hidden md:flex')}
        >
          {!selected ? (
            <div className="grid h-full place-items-center">
              <EmptyState
                icon={<InboxIcon />}
                title="Select a conversation"
                body="Choose a Messenger conversation to read and reply."
              />
            </div>
          ) : (
            <>
              <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-surface px-4">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="md:hidden"
                  aria-label="Back to conversations"
                  onClick={() => setSearchParams({}, { replace: true })}
                >
                  <ChevronLeft aria-hidden="true" />
                </Button>
                <div className="min-w-0 flex-1">
                  <h2 className="truncate font-head text-[17px] font-semibold">
                    {selected.contactName}
                  </h2>
                  <p className="text-xs capitalize text-muted">Messenger · {selected.status}</p>
                </div>
                {canManage && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={actionBusy}
                    icon={<CheckCheck />}
                    onClick={() =>
                      changeStatus(selected.status === 'resolved' ? 'open' : 'resolved')
                    }
                  >
                    {selected.status === 'resolved' ? 'Reopen' : 'Resolve'}
                  </Button>
                )}
              </header>
              {messages.status === 'loading' && (
                <div className="space-y-3 p-5" aria-busy="true">
                  <Skeleton className="h-10 w-2/3" />
                  <Skeleton className="ml-auto h-10 w-1/2" />
                </div>
              )}
              {messages.status === 'error' && (
                <ErrorState
                  body="Messages couldn't be loaded."
                  action={<Button onClick={messages.reload}>Try again</Button>}
                />
              )}
              {messages.status === 'ready' && messageRows.length === 0 && (
                <div className="grid flex-1 place-items-center">
                  <EmptyState
                    icon={<InboxIcon />}
                    title="No text messages"
                    body="This conversation has no supported text messages yet."
                  />
                </div>
              )}
              {messages.status === 'ready' && messageRows.length > 0 && (
                <ol
                  className="quiet-scroll flex-1 space-y-4 overflow-y-auto px-4 py-5 md:px-6"
                  aria-label="Messages"
                >
                  {messageRows.map((message) => (
                    <MessageBubble key={message.id} message={message} />
                  ))}
                </ol>
              )}
              {selected.status === 'resolved' && (
                <p className="border-t border-line bg-surface-2 px-4 py-2 text-center text-xs text-muted">
                  This conversation is resolved. Reopen it to reply.
                </p>
              )}
              {selected.autopilotHandoff && (
                <p
                  className="border-t border-warning/30 bg-warning-subtle px-4 py-2 text-center text-xs text-warning"
                  role="note"
                >
                  AI auto-pilot handed this to a person:{' '}
                  {HANDOFF_REASONS[selected.autopilotHandoff] ?? 'it needs a human reply'}. Please
                  reply.
                </p>
              )}
              <form className="border-t border-line bg-surface p-3 md:px-5" onSubmit={submit}>
                {unknownDeliveryNeedsReview && (
                  <div
                    className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-ui border border-warning/30 bg-warning-subtle p-3 text-xs"
                    role="alert"
                  >
                    <p>
                      A previous reply has unknown delivery status
                      {unknownMessage
                        ? ` (sent ${formatTime(unknownMessage.sentAt)}: “${unknownMessage.text.slice(0, 80)}${unknownMessage.text.length > 80 ? '…' : ''}”)`
                        : selected.unknownDeliveryAt
                          ? ` (sent ${formatTime(selected.unknownDeliveryAt)}${selected.unknownDeliveryText ? `: “${selected.unknownDeliveryText.slice(0, 80)}”` : ''})`
                          : ''}
                      . Check the conversation in Meta before sending another reply.
                    </p>
                    {canManage ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={acknowledgingUnknown}
                        disabled={acknowledgingUnknown}
                        onClick={acknowledgeUnknown}
                      >
                        I checked in Meta
                      </Button>
                    ) : (
                      <span>Ask an owner or manager to check it in Meta.</span>
                    )}
                  </div>
                )}
                {canReply && selected.status !== 'resolved' && (
                  <AiSuggestionPanel
                    key={selected.id}
                    drafts={aiDrafts}
                    businessId={business.id}
                    conversationId={selected.id}
                    disabled={sending}
                    useDisabled={unknownDeliveryNeedsReview}
                    latestMessageId={messageRows.at(-1)?.id ?? null}
                    onUse={(text) => {
                      setDraft(text.slice(0, 2000));
                      replyRef.current?.focus();
                    }}
                  />
                )}
                <label className="sr-only" htmlFor="messenger-reply">
                  Reply to {selected.contactName}
                </label>
                <textarea
                  ref={replyRef}
                  id="messenger-reply"
                  rows={2}
                  maxLength={2000}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  disabled={
                    !canReply ||
                    selected.status === 'resolved' ||
                    sending ||
                    unknownDeliveryNeedsReview
                  }
                  placeholder="Write a reply…"
                  className="w-full resize-y rounded-ui border-[1.5px] border-line-strong bg-bg px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 disabled:opacity-60"
                />
                <div className="mt-2 flex items-center justify-between gap-3">
                  <span className="text-[11px] text-muted">
                    Replies are text-only and allowed within 24 hours of the customer’s message.{' '}
                    {autopilotOn
                      ? 'AI auto-pilot is on: confident answers are sent automatically.'
                      : 'AI drafts are never sent automatically.'}
                  </span>
                  <Button
                    type="submit"
                    size="sm"
                    variant="primary"
                    disabled={
                      !canReply ||
                      selected.status === 'resolved' ||
                      !draft.trim() ||
                      sending ||
                      unknownDeliveryNeedsReview
                    }
                    icon={<SendHorizontal />}
                  >
                    {sending ? 'Sending' : 'Send'}
                  </Button>
                </div>
              </form>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

const CHANNELS = [
  { value: 'messenger', label: 'Messenger', search: '' },
  { value: 'website', label: 'Website chat', search: '?channel=website' },
  { value: 'contact', label: 'Contact form', search: '?channel=contact' },
];

/**
 * The unified inbox: Messenger conversations and website chats side by side. Each channel keeps
 * its own data and reply path (website replies never go through Facebook).
 */
export default function InboxPage() {
  const [searchParams] = useSearchParams();
  const requested = searchParams.get('channel');
  const channel = CHANNELS.some((c) => c.value === requested) ? requested : 'messenger';
  return (
    <div className="flex h-full min-h-[520px] flex-col">
      <nav
        aria-label="Inbox channels"
        className="no-bar flex gap-2 overflow-x-auto border-b-[1.5px] border-line bg-surface px-4 py-2.5 md:px-6"
      >
        {CHANNELS.map((item) => (
          <Link
            key={item.value}
            to={{ search: item.search }}
            aria-current={channel === item.value ? 'page' : undefined}
            className={cn(
              'inline-flex h-9 shrink-0 items-center rounded-full border-[1.5px] px-4 text-[13px] font-bold whitespace-nowrap transition-colors',
              channel === item.value
                ? 'border-edge-ink bg-tab text-tab-fg'
                : 'border-line-strong text-fg hover:border-fg hover:bg-primary-subtle hover:text-primary',
            )}
          >
            {item.label}
          </Link>
        ))}
      </nav>
      <div className="flex min-h-0 flex-1 flex-col">
        {channel === 'website' ? (
          <WebChatInbox />
        ) : channel === 'contact' ? (
          <ContactInbox />
        ) : (
          <MessengerInbox />
        )}
      </div>
    </div>
  );
}
