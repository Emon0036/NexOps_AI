import { Bot, ChevronLeft, Globe, SendHorizontal, Trash2, UserRound } from 'lucide-react';
import { io } from 'socket.io-client';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useBusiness } from '../../app/businessContext.js';
import { cn } from '../../shared/lib/cn.js';
import { formatTime, timeAgo } from '../../shared/lib/format.js';
import { formatMoney } from '../../shared/lib/money.js';
import { useResource } from '../../shared/lib/useResource.js';
import { Badge } from '../../shared/ui/Badge.jsx';
import { Button } from '../../shared/ui/Button.jsx';
import { Modal } from '../../shared/ui/Dialog.jsx';
import { EmptyState, ErrorState, Skeleton } from '../../shared/ui/states.jsx';
import { Tabs } from '../../shared/ui/Tabs.jsx';
import {
  deleteWebChat,
  getWebChat,
  listWebChats,
  replyWebChat,
  setWebChatStatus,
} from './webChatApi.js';

const STATUS = {
  waiting: { label: 'Waiting for a person', tone: 'warning' },
  human: { label: 'With the team', tone: 'info' },
  ai: { label: 'AI assistant', tone: 'neutral' },
  closed: { label: 'Closed', tone: 'neutral' },
};
const FLAGS = {
  ai_unavailable: 'AI was not available',
  daily_limit: 'Daily AI limit reached',
  session_limit: 'Chat AI limit reached',
  timeout: 'AI timed out',
  provider_error: 'AI provider error',
  rate_limited: 'AI provider busy',
  invalid_response: 'AI answer unusable',
  model_unavailable: 'AI model unavailable',
};
const POLL_MS = 15_000;

function ChatMessage({ message }) {
  if (message.author === 'system') {
    return (
      <li className="text-center text-xs text-muted">
        <p>{message.text}</p>
        {message.flag && (
          <p className="mt-0.5 text-[11px]">({FLAGS[message.flag] ?? message.flag})</p>
        )}
      </li>
    );
  }
  const customer = message.author === 'customer';
  const label =
    message.author === 'ai'
      ? 'AI assistant'
      : message.author === 'staff'
        ? message.staffName
        : null;
  return (
    <li className={cn('flex flex-col', customer ? 'items-start' : 'items-end')}>
      <p
        className={cn(
          'max-w-[82%] rounded-2xl px-3.5 py-2 text-sm leading-relaxed whitespace-pre-wrap',
          customer && 'rounded-bl-md bg-surface-2',
          message.author === 'staff' && 'rounded-br-md bg-primary text-primary-fg',
          message.author === 'ai' && 'rounded-br-md border border-line bg-surface',
        )}
      >
        {message.text}
      </p>
      {message.products.length > 0 && (
        <ul
          className="mt-1.5 flex max-w-[82%] flex-wrap justify-end gap-1.5"
          aria-label="Products shown"
        >
          {message.products.map((product) => (
            <li key={product.slug}>
              <Badge tone="neutral">
                {product.name} · {formatMoney(product.price, product.currency)}
                {!product.inStock && ' · sold out'}
              </Badge>
            </li>
          ))}
        </ul>
      )}
      {message.orderNumbers?.length > 0 && (
        <span className="mt-1 text-[11px] text-muted">
          Showed the shopper their order {message.orderNumbers.join(', ')}
        </span>
      )}
      {message.cartProposal && (
        <span className="mt-1 text-[11px] text-muted">
          Offered add-to-cart: {message.cartProposal.quantity} × {message.cartProposal.slug}
        </span>
      )}
      <span className="mt-1 flex items-center gap-1.5 text-[11px] text-muted">
        {label && <span>{label} ·</span>}
        <time dateTime={message.createdAt}>{formatTime(message.createdAt)}</time>
      </span>
    </li>
  );
}

/**
 * Website chats from the storefront. Separate from Messenger on purpose: replies here go back to
 * the shopper's chat window only, never through Facebook.
 */
export function WebChatInbox() {
  const { business, role } = useBusiness();
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState('open');
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [live, setLive] = useState(false);
  const pendingId = useRef(null);
  const canReply = ['owner', 'manager', 'agent'].includes(role);
  const canDelete = ['owner', 'manager'].includes(role);
  const selectedId = params.get('chat');

  const list = useResource(`webchat:list:${business.id}:${filter}`, (signal) =>
    listWebChats(business.id, filter, signal),
  );
  const thread = useResource(
    selectedId ? `webchat:chat:${business.id}:${selectedId}` : null,
    (signal) => getWebChat(business.id, selectedId, signal),
  );
  const reloadList = list.reload;
  const reloadThread = thread.reload;
  const selectedRef = useRef(selectedId);
  useEffect(() => {
    selectedRef.current = selectedId;
  }, [selectedId]);

  // Live updates through the inbox room; polling covers the gaps.
  useEffect(() => {
    const socket = io({ withCredentials: true, transports: ['websocket'] });
    socket.on('connect', () => {
      socket.emit('business:join', { businessId: business.id }, (result) =>
        setLive(Boolean(result?.ok)),
      );
    });
    socket.on('disconnect', () => setLive(false));
    socket.on('connect_error', () => setLive(false));
    socket.on('webchat:updated', (event) => {
      if (event?.businessId !== business.id) return;
      reloadList();
      if (event.chatId === selectedRef.current) reloadThread();
    });
    return () => socket.disconnect();
  }, [business.id, reloadList, reloadThread]);

  useEffect(() => {
    if (live) return undefined;
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      reloadList();
      if (selectedRef.current) reloadThread();
    };
    const timer = setInterval(refresh, POLL_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [live, reloadList, reloadThread]);

  const select = (id) => setParams(id ? { channel: 'website', chat: id } : { channel: 'website' });
  const chats = list.status === 'ready' ? list.data.chats : [];
  const counts = list.status === 'ready' ? list.data.counts : null;
  const assistantAvailable = list.status === 'ready' && list.data.assistantAvailable;
  const chat = thread.status === 'ready' ? thread.data.chat : null;
  const messages = thread.status === 'ready' ? thread.data.messages : [];

  async function act(work) {
    setBusy(true);
    setError('');
    try {
      await work();
      reloadList();
    } catch (err) {
      setError(err?.message ?? 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  }

  function submit(event) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || !chat) return;
    pendingId.current ??= crypto.randomUUID();
    act(async () => {
      await replyWebChat(business.id, chat.id, { text, clientRequestId: pendingId.current });
      pendingId.current = null;
      setDraft('');
      reloadThread();
    });
  }

  const changeStatus = (status) =>
    act(async () => {
      const data = await setWebChatStatus(business.id, chat.id, status);
      thread.setData(data);
    });

  if (
    list.status === 'ready' &&
    !list.data.chatEnabled &&
    list.data.counts.unread === 0 &&
    chats.length === 0
  ) {
    return (
      <div className="grid flex-1 place-items-center p-6">
        <EmptyState
          icon={<Globe />}
          title="Website chat is off"
          body="Turn on customer chat in Storefront settings to let shoppers ask questions on your store. Their chats appear here."
          action={
            role === 'owner' ? (
              <Link
                to={`/app/${business.id}/storefront`}
                className="text-sm font-medium text-primary underline"
              >
                Open Storefront settings
              </Link>
            ) : null
          }
        />
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-surface px-4 py-3 md:px-6">
        <div className="flex items-center gap-2">
          <Globe className="size-5 text-muted" aria-hidden="true" />
          <div>
            <h1 className="font-head text-title font-semibold">Website chat</h1>
            <p className="text-xs text-muted">
              Questions from your store’s chat window. Replying takes a chat over from the AI
              assistant. ·{' '}
              <span aria-live="polite">{live ? 'Live updates on' : 'Checking every 15 s'}</span>
            </p>
          </div>
        </div>
      </div>
      {error && (
        <div
          className="border-b border-danger/20 bg-danger-subtle px-4 py-2 text-sm text-danger"
          role="alert"
        >
          {error}
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        <aside
          className={cn(
            'flex w-full shrink-0 flex-col border-r border-line bg-surface md:w-[320px]',
            selectedId && 'hidden md:flex',
          )}
          aria-label="Website chats"
        >
          <div className="border-b border-line px-4 pt-3">
            <Tabs
              label="Chat filter"
              value={filter}
              onChange={(value) => {
                setFilter(value);
                select(null);
              }}
              controls="webchat-list"
              className="gap-3"
              options={[
                {
                  value: 'open',
                  label: 'Needs a person',
                  count: counts ? counts.waiting + counts.human : undefined,
                },
                { value: 'ai', label: 'AI' },
                { value: 'closed', label: 'Closed' },
                { value: 'all', label: 'All' },
              ]}
            />
          </div>
          {list.status === 'loading' && <Skeleton className="m-3 h-40" />}
          {list.status === 'error' && (
            <ErrorState
              body="Website chats couldn't be loaded."
              action={<Button onClick={reloadList}>Try again</Button>}
            />
          )}
          {list.status === 'ready' && (
            <ul
              id="webchat-list"
              className="quiet-scroll min-h-0 flex-1 overflow-y-auto p-2"
              aria-label="Chats"
            >
              {chats.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => select(item.id)}
                    aria-current={item.id === selectedId || undefined}
                    className={cn(
                      'flex w-full items-start gap-3 rounded-ui px-3 py-3 text-left hover:bg-surface-2',
                      item.id === selectedId && 'bg-primary-subtle',
                    )}
                  >
                    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-2 text-muted">
                      {item.status === 'ai' ? (
                        <Bot className="size-4" />
                      ) : (
                        <UserRound className="size-4" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-medium">
                          {item.customerName ?? `Shopper #${item.id}`}
                        </span>
                        {item.lastMessageAt && (
                          <span className="shrink-0 text-[11px] text-muted">
                            {timeAgo(item.lastMessageAt)}
                          </span>
                        )}
                      </span>
                      <span className="mt-1 flex items-center justify-between gap-2">
                        <span className="truncate text-xs text-muted">{item.preview}</span>
                        {item.unread > 0 && <Badge tone="info">{item.unread}</Badge>}
                      </span>
                      <span className="mt-1.5 block">
                        <Badge tone={STATUS[item.status].tone}>{STATUS[item.status].label}</Badge>
                      </span>
                    </span>
                  </button>
                </li>
              ))}
              {chats.length === 0 && (
                <li>
                  <EmptyState
                    icon={<Globe />}
                    title={filter === 'open' ? 'No one is waiting' : 'No chats'}
                    body={
                      filter === 'open'
                        ? 'Chats appear here when a shopper asks for a person or the AI can’t help.'
                        : `Website chats are kept for ${list.data.retentionDays} days after the last message.`
                    }
                  />
                </li>
              )}
            </ul>
          )}
        </aside>

        <section
          aria-label="Chat"
          className={cn('min-w-0 flex-1 flex-col bg-bg', selectedId ? 'flex' : 'hidden md:flex')}
        >
          {!selectedId ? (
            <div className="grid h-full place-items-center">
              <EmptyState
                icon={<Globe />}
                title="Select a chat"
                body="Choose a website chat to read and reply."
              />
            </div>
          ) : (
            <>
              <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-2 border-b border-line bg-surface px-4 py-2">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="md:hidden"
                  aria-label="Back to chats"
                  onClick={() => select(null)}
                >
                  <ChevronLeft aria-hidden="true" />
                </Button>
                <div className="min-w-0 flex-1">
                  <h2 className="truncate font-head text-[17px] font-semibold">
                    {chat?.customerName ?? `Shopper #${selectedId}`}
                  </h2>
                  {chat && (
                    <p className="text-xs text-muted">
                      Website · {STATUS[chat.status].label}
                      {chat.customerName && ' · Signed in to the store'}
                    </p>
                  )}
                </div>
                {chat && canReply && chat.status !== 'human' && chat.status !== 'closed' && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => changeStatus('human')}
                  >
                    Take over
                  </Button>
                )}
                {chat && canReply && chat.status === 'human' && assistantAvailable && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => changeStatus('ai')}
                  >
                    Hand back to AI
                  </Button>
                )}
                {chat && canReply && chat.status !== 'closed' && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => changeStatus('closed')}
                  >
                    Close
                  </Button>
                )}
                {chat && canDelete && (
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label="Delete chat"
                    disabled={busy}
                    onClick={() => setConfirmDelete(true)}
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                )}
              </header>
              {thread.status === 'loading' && (
                <div className="space-y-3 p-5" aria-busy="true">
                  <Skeleton className="h-10 w-2/3" />
                  <Skeleton className="ml-auto h-10 w-1/2" />
                </div>
              )}
              {thread.status === 'error' && (
                <ErrorState
                  body="This chat couldn't be loaded. It may have been deleted."
                  action={<Button onClick={() => select(null)}>Back to chats</Button>}
                />
              )}
              {thread.status === 'ready' && (
                <ol
                  className="quiet-scroll flex-1 space-y-4 overflow-y-auto px-4 py-5 md:px-6"
                  aria-label="Messages"
                >
                  {messages.map((message) => (
                    <ChatMessage key={message.id} message={message} />
                  ))}
                </ol>
              )}
              {chat && canReply && (
                <form className="border-t border-line bg-surface p-3 md:px-5" onSubmit={submit}>
                  <label className="sr-only" htmlFor="webchat-reply">
                    Reply to shopper
                  </label>
                  <textarea
                    id="webchat-reply"
                    rows={2}
                    maxLength={2000}
                    value={draft}
                    onChange={(event) => {
                      setDraft(event.target.value);
                      pendingId.current = null;
                    }}
                    disabled={busy}
                    placeholder="Write a reply…"
                    className="w-full resize-y rounded-ui border-[1.5px] border-line-strong bg-bg px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 disabled:opacity-60"
                  />
                  <div className="mt-2 flex items-center justify-between gap-3">
                    <span className="text-[11px] text-muted">
                      {!assistantAvailable
                        ? 'The AI assistant is off for this store, so your team answers every chat.'
                        : chat.status === 'human'
                          ? 'You have this chat. The AI assistant stays quiet until you hand it back.'
                          : 'Sending a reply takes this chat over from the AI assistant.'}
                    </span>
                    <Button
                      type="submit"
                      size="sm"
                      variant="primary"
                      disabled={busy || !draft.trim()}
                      icon={<SendHorizontal />}
                    >
                      {busy ? 'Sending' : 'Send'}
                    </Button>
                  </div>
                </form>
              )}
            </>
          )}
        </section>
      </div>
      <Modal
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Delete this chat?"
        desc="All messages in it are removed for good. The shopper’s chat window starts fresh."
        footer={
          <>
            <Button onClick={() => setConfirmDelete(false)}>Keep chat</Button>
            <Button
              variant="danger"
              disabled={busy}
              onClick={() =>
                act(async () => {
                  await deleteWebChat(business.id, selectedId);
                  setConfirmDelete(false);
                  select(null);
                })
              }
            >
              Delete chat
            </Button>
          </>
        }
      />
    </div>
  );
}
