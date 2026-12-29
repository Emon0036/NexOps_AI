import { ArrowUp, Check, MessageCircle, MoreHorizontal, X } from 'lucide-react';
import { BagIcon } from './BagIcon.jsx';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { formatMoney } from '../../shared/lib/money.js';
import { useFocusTrap } from '../../shared/lib/useFocusTrap.js';
import { useMediaQuery } from '../../shared/lib/useMediaQuery.js';
import { addToCart, useCart } from './cart.js';
import { isSignedOut, listAccountOrders } from './account/accountApi.js';
import { useAccount } from './account/AccountContext.js';
import {
  askForPerson,
  attachChat,
  deleteChat,
  pageContext,
  saveChatToken,
  savedChatToken,
  sendChatMessage,
  startChat,
  syncChat,
} from './chatApi.js';
import { savedOrders, trackingPath } from './savedOrders.js';
import { useStore } from './StoreContext.js';
import { trackOrder } from './storeApi.js';

const MAX_TEXT = 1000;
const POLL_OPEN_MS = 5000;
const POLL_CLOSED_MS = 20000;
const BANGLA = /[ঀ-৿]/;
const STATUS_LABELS = {
  pending: 'Placed',
  confirmed: 'Confirmed',
  processing: 'Packed',
  shipped: 'On the way',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  returned: 'Returned',
};

const SUGGESTIONS = {
  product: ['Is this in stock?', 'How long does delivery take?', 'Can I return it?'],
  cart: ['How much is delivery?', 'How long does delivery take?', 'Can I pay cash on delivery?'],
  other: ['What do you recommend?', 'How much is delivery?', 'ডেলিভারি কত দিনে হয়?'],
};

const uuid = () => crypto.randomUUID();
const langOf = (text) => (BANGLA.test(text) ? 'bn' : undefined);

/** Adds new messages and replaces optimistic ones, keeping server order. */
function merge(current, incoming, replaceId) {
  const byId = new Map(current.filter((m) => m.id !== replaceId).map((m) => [m.id, m]));
  for (const message of incoming) byId.set(message.id, message);
  const list = [...byId.values()];
  const numeric = (m) => (m.pending ? Number.MAX_SAFE_INTEGER : Number(m.id));
  return list.sort((a, b) => numeric(a) - numeric(b));
}

function ProductRow({ product, onNavigate }) {
  const { slug } = useStore();
  return (
    <Link
      to={`/store/${slug}/products/${product.slug}`}
      onClick={onNavigate}
      className="flex items-center gap-3 n-inset !p-2 hover:bg-(--s-soft)"
    >
      <span className="s-frame size-14 shrink-0">
        {product.image && (
          <img src={product.image.url} alt="" width={56} height={56} loading="lazy" />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span
          className="s-clamp-2 block text-[14px] leading-snug font-medium"
          lang={langOf(product.name)}
        >
          {product.name}
        </span>
        {product.options && (
          <span className="block text-[12px] s-muted">
            {Object.values(product.options).join(', ')}
          </span>
        )}
        <span className="mt-0.5 block text-[13px] tabular-nums">
          {formatMoney(product.price, product.currency)}
          {!product.inStock && <span className="s-muted"> · Sold out</span>}
        </span>
      </span>
    </Link>
  );
}

function CartProposal({ proposal, product, added, onAdd }) {
  if (!product) return null;
  return (
    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 n-info">
      <p className="text-[13px]">
        Add {proposal.quantity} × <span lang={langOf(product.name)}>{product.name}</span> to your
        cart?
      </p>
      {added ? (
        <span className="inline-flex items-center gap-1 text-[13px] font-medium">
          <Check size={16} aria-hidden="true" /> Added
        </span>
      ) : (
        <button type="button" className="s-btn min-h-9! px-3! text-[13px]" onClick={onAdd}>
          <BagIcon size={15} aria-hidden="true" /> Add to cart
        </button>
      )}
    </div>
  );
}

function OrderRow({ to, orderNumber, status, onNavigate }) {
  return (
    <Link
      to={to}
      onClick={onNavigate}
      className="flex items-center justify-between gap-3 rounded-[13px] border s-rule bg-(--s-surface) px-3 py-2.5 hover:bg-(--s-soft)"
    >
      <span className="min-w-0 text-[14px] font-medium break-all">{orderNumber}</span>
      <span className="shrink-0 text-[13px] s-muted">{status}</span>
    </Link>
  );
}

/** Where an answer came from: the store's own policy or FAQ page. */
function Sources({ sources, onNavigate }) {
  const { slug } = useStore();
  return (
    <p className="mt-1.5 text-[12px] s-muted">
      From{' '}
      {sources.map((source, index) => (
        <span key={`${source.page}:${source.label}`}>
          {index > 0 && ', '}
          <Link
            to={`/store/${slug}/${source.page}`}
            className="s-link"
            lang={langOf(source.label)}
            onClick={onNavigate}
          >
            {source.label}
          </Link>
        </span>
      ))}
    </p>
  );
}

function Message({
  message,
  storeName,
  added,
  onAdd,
  onHandoff,
  canHandoff,
  onRetry,
  onNavigate,
  onCheckOrder,
  signedIn,
}) {
  const { slug } = useStore();
  if (message.author === 'system') {
    return (
      <li className="px-2 text-center text-[13px] s-muted">
        <p lang={langOf(message.text)}>{message.text}</p>
        {message.suggestHandoff && canHandoff && (
          <button type="button" className="s-link mt-1 text-[13px]" onClick={onHandoff}>
            Talk to a person
          </button>
        )}
      </li>
    );
  }
  const mine = message.author === 'customer';
  const who = mine ? 'You' : message.author === 'staff' ? `${storeName} team` : 'Assistant';
  const proposed =
    message.cartProposal && message.products.find((p) => p.slug === message.cartProposal.slug);
  return (
    <li className={mine ? 'flex flex-col items-end' : 'flex flex-col items-start'}>
      <span className="sr-only">{who}: </span>
      {!mine && (
        <span aria-hidden="true" className="mb-1 text-[12px] s-muted">
          {who}
        </span>
      )}
      <p
        lang={langOf(message.text)}
        className="s-bubble"
        data-mine={mine || undefined}
        data-failed={message.failed || undefined}
      >
        {message.text}
      </p>
      {message.pending && (
        <span className="mt-1 text-[12px] s-muted" role="status">
          Sending
        </span>
      )}
      {message.failed && (
        <span className="mt-1 text-[12px] text-(--s-danger)">
          Not sent.{' '}
          <button type="button" className="s-link" onClick={() => onRetry(message)}>
            Try again
          </button>
        </span>
      )}
      {message.sources?.length > 0 && <Sources sources={message.sources} onNavigate={onNavigate} />}
      {message.orders?.length > 0 && (
        <ul className="mt-2 grid w-full gap-2" aria-label="Your orders">
          {message.orders.map((order) => (
            <li key={order.orderNumber}>
              <OrderRow
                to={`/store/${slug}/account/orders/${order.orderNumber}`}
                orderNumber={order.orderNumber}
                status={STATUS_LABELS[order.status] ?? 'View'}
                onNavigate={onNavigate}
              />
            </li>
          ))}
        </ul>
      )}
      {message.orderHelp && (
        <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
          {!signedIn && (
            <Link to={`/store/${slug}/account/sign-in`} className="s-link" onClick={onNavigate}>
              Sign in
            </Link>
          )}
          <button type="button" className="s-link" onClick={onCheckOrder}>
            Check an order
          </button>
        </p>
      )}
      {message.products?.length > 0 && (
        <ul className="mt-2 grid w-full gap-2" aria-label="Products mentioned">
          {message.products.map((product) => (
            <li key={product.slug}>
              <ProductRow product={product} onNavigate={onNavigate} />
            </li>
          ))}
        </ul>
      )}
      {message.cartProposal && (
        <div className="w-full">
          <CartProposal
            proposal={message.cartProposal}
            product={proposed}
            added={added}
            onAdd={() => onAdd(message)}
          />
        </div>
      )}
      {message.author === 'ai' && message.suggestHandoff && canHandoff && (
        <button type="button" className="s-link mt-1.5 text-[13px]" onClick={onHandoff}>
          Talk to a person
        </button>
      )}
    </li>
  );
}

function OrdersView({ onBack, onNavigate }) {
  const { slug } = useStore();
  const { status: accountStatus, signedOut } = useAccount();
  const signedIn = accountStatus === 'signedIn';
  const saved = useMemo(() => savedOrders(slug).slice(0, 5), [slug]);
  const [statuses, setStatuses] = useState({});
  const [mine, setMine] = useState(null);
  const [mineFailed, setMineFailed] = useState(false);
  useEffect(() => {
    if (!signedIn) return undefined;
    const controller = new AbortController();
    listAccountOrders(slug, { page: 1, pageSize: 5 }, controller.signal)
      .then((data) => setMine(data.items))
      .catch((err) => {
        if (err?.name === 'AbortError') return;
        if (isSignedOut(err)) signedOut();
        else setMineFailed(true);
      });
    return () => controller.abort();
  }, [signedIn, signedOut, slug]);
  const own = new Set((mine ?? []).map((order) => order.orderNumber));
  const orders = saved.filter((order) => !own.has(order.orderNumber));
  useEffect(() => {
    const controller = new AbortController();
    for (const order of saved) {
      trackOrder(slug, order.token, controller.signal)
        .then((data) =>
          setStatuses((s) => ({ ...s, [order.orderNumber]: data.order?.status ?? 'unknown' })),
        )
        .catch(() => setStatuses((s) => ({ ...s, [order.orderNumber]: 'unknown' })));
    }
    return () => controller.abort();
  }, [saved, slug]);
  return (
    <div className="flex-1 overflow-y-auto px-4 py-4">
      <h3 className="s-head text-lg">Check an order</h3>
      {signedIn && mine === null && !mineFailed && (
        <p className="mt-2 text-[14px] s-muted" role="status">
          Loading your orders
        </p>
      )}
      {mineFailed && (
        <p className="mt-2 text-[14px] text-(--s-danger)" role="alert">
          Your account orders couldn’t be loaded. Go back to the chat and try again.
        </p>
      )}
      {mine?.length > 0 && (
        <>
          <p className="mt-1 text-[13px] s-muted">Orders in your account.</p>
          <ul className="mt-3 mb-4 grid gap-2" aria-label="Orders in your account">
            {mine.map((order) => (
              <li key={order.orderNumber}>
                <OrderRow
                  to={`/store/${slug}/account/orders/${order.orderNumber}`}
                  orderNumber={order.orderNumber}
                  status={STATUS_LABELS[order.status] ?? 'View'}
                  onNavigate={onNavigate}
                />
              </li>
            ))}
          </ul>
        </>
      )}
      {orders.length === 0 ? (
        !(mine?.length > 0) &&
        !(signedIn && mine === null) && (
          <p className="mt-2 text-[14px] s-muted">
            No orders from this device. Open the tracking link from your order confirmation to see
            its status{signedIn ? '.' : ', or '}
            {!signedIn && (
              <Link to={`/store/${slug}/account/sign-in`} className="s-link" onClick={onNavigate}>
                sign in
              </Link>
            )}
            {!signedIn && ' if you ordered with an account.'}
          </p>
        )
      ) : (
        <>
          <p className="mt-1 text-[13px] s-muted">Orders placed on this device.</p>
          <ul className="mt-3 grid gap-2">
            {orders.map((order) => (
              <li key={order.orderNumber}>
                <OrderRow
                  to={trackingPath(slug, order.token)}
                  orderNumber={order.orderNumber}
                  status={
                    statuses[order.orderNumber] === undefined
                      ? 'Checking'
                      : (STATUS_LABELS[statuses[order.orderNumber]] ?? 'View')
                  }
                  onNavigate={onNavigate}
                />
              </li>
            ))}
          </ul>
        </>
      )}
      <button type="button" className="s-btn-quiet mt-4 w-full" onClick={onBack}>
        Back to chat
      </button>
    </div>
  );
}

/** Height and offset of the visible area, so the composer stays above a phone's keyboard. */
function useVisualViewport(active) {
  const [box, setBox] = useState(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!active || !viewport) return undefined;
    const update = () => setBox({ height: viewport.height, top: viewport.offsetTop });
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      setBox(null);
    };
  }, [active]);
  return box;
}

/**
 * The store's chat: an AI shopping assistant that answers from published products and policies,
 * and the store team when the shopper asks for a person. Opens only when the shopper asks; the
 * cart changes only when the shopper presses Add to cart.
 *
 * The chat belongs to whoever is here now: signing in, out or switching account starts the panel
 * over from the server, so one shopper's messages and orders never stay on screen for another.
 */
export function ChatWidget() {
  const { slug } = useStore();
  const { status, account } = useAccount();
  const [open, setOpen] = useState(false);
  // What a shopper had typed when their session turned out to be over.
  const [unsent, setUnsent] = useState(null);
  // Whose chat to open is unknown until the session check answers (it also settles on failure).
  if (status === 'loading') return null;
  const shopper = status === 'signedIn' ? account.id : 'guest';
  return (
    <ChatSession
      key={`${slug}:${shopper}`}
      open={open}
      setOpen={setOpen}
      unsent={unsent}
      setUnsent={setUnsent}
    />
  );
}

const ACCOUNT_CHAT = Object.freeze({ account: true });

function ChatSession({ open, setOpen, unsent, setUnsent }) {
  const { store, slug, announce } = useStore();
  const { status: accountStatus, signedOut } = useAccount();
  const signedIn = accountStatus === 'signedIn';
  const location = useLocation();
  const lines = useCart(slug);
  const mobile = useMediaQuery('(max-width: 639px)', false);
  const titleId = useId();
  const [view, setView] = useState('chat');
  const [token, setToken] = useState(() => savedChatToken(slug));
  const [saveOffer, setSaveOffer] = useState('ask');
  // A guest chat on this device stays a guest chat until the shopper saves it.
  const chatRef = useMemo(
    () => (token ? { token } : signedIn ? ACCOUNT_CHAT : null),
    [token, signedIn],
  );
  const [chat, setChat] = useState(null);
  const [assistant, setAssistant] = useState(true);
  const [messages, setMessages] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [text, setText] = useState(unsent ?? '');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(
    unsent === null ? '' : 'You were signed out, so your message wasn’t sent.',
  );
  const [unread, setUnread] = useState(false);
  const [added, setAdded] = useState(() => new Set());
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const launcherRef = useRef(null);
  const inputRef = useRef(null);
  const logRef = useRef(null);
  const atEndRef = useRef(true);
  const page = pageContext(location.pathname, slug);
  const onCheckout = page.type === 'checkout';
  const lastId = messages.filter((m) => !m.pending && !m.failed).at(-1)?.id;
  const people = chat?.status === 'waiting' || chat?.status === 'human';

  const close = useCallback(() => {
    setOpen(false);
    setMenuOpen(false);
    window.setTimeout(() => launcherRef.current?.focus(), 0);
  }, [setOpen]);
  const trapRef = useFocusTrap(open && mobile, close);
  const viewport = useVisualViewport(open && mobile);

  const forget = useCallback(() => {
    saveChatToken(slug, null);
    setToken(null);
    setChat(null);
    setMessages([]);
  }, [slug]);

  // Load the saved chat the first time the panel opens.
  useEffect(() => {
    if (!open || loaded) return undefined;
    const controller = new AbortController();
    startChat(slug, chatRef, controller.signal)
      .then((data) => {
        setAssistant(data.assistant);
        if (data.chat) {
          setChat(data.chat);
          setMessages(data.messages);
        } else if (token) {
          forget();
          // The guest chat is gone; a signed-in shopper may still have one in their account.
          if (signedIn) return;
        }
        setLoaded(true);
        setLoadError(false);
      })
      .catch((err) => {
        if (err?.name === 'AbortError') return;
        if (isSignedOut(err)) signedOut();
        else setLoadError(true);
      });
    return () => controller.abort();
  }, [open, loaded, slug, token, chatRef, forget, signedIn, signedOut]);

  // While a person handles the chat, check for their replies.
  useEffect(() => {
    if (!chatRef || !people) return undefined;
    const controller = new AbortController();
    const timer = window.setInterval(
      () => {
        syncChat(slug, chatRef, lastId, controller.signal)
          .then((data) => {
            setChat(data.chat);
            if (data.messages.length > 0) {
              setMessages((current) => merge(current, data.messages));
              if (!open && data.messages.some((m) => m.author === 'staff')) setUnread(true);
            }
          })
          .catch((err) => {
            if (isSignedOut(err)) signedOut();
            else if (err?.status === 404) forget();
          });
      },
      open ? POLL_OPEN_MS : POLL_CLOSED_MS,
    );
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [chatRef, people, open, slug, lastId, forget, signedOut]);

  useEffect(() => setUnsent(null), [setUnsent]);

  useEffect(() => {
    if (open && view === 'chat') logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [messages, open, view, sending]);

  // Keep the latest message in view when the panel shrinks (phone keyboard, rotation),
  // unless the shopper has scrolled up to read.
  useEffect(() => {
    const log = logRef.current;
    if (!open || view !== 'chat' || !log || !window.ResizeObserver) return undefined;
    atEndRef.current = true;
    const observer = new ResizeObserver(() => {
      if (atEndRef.current) log.scrollTo({ top: log.scrollHeight });
    });
    observer.observe(log);
    return () => observer.disconnect();
  }, [open, view]);

  useEffect(() => {
    if (!open || !mobile) return undefined;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open, mobile]);

  useEffect(() => {
    if (open && !mobile) inputRef.current?.focus();
  }, [open, mobile]);

  async function deliver(body, optimisticId) {
    setSending(true);
    setError('');
    try {
      let data;
      try {
        data = await sendChatMessage(slug, { ...body, ...chatRef });
      } catch (err) {
        if (err?.status === 404 && err.code === 'CHAT_NOT_FOUND') {
          forget();
          data = await sendChatMessage(slug, { ...body, ...(signedIn ? ACCOUNT_CHAT : {}) });
        } else {
          throw err;
        }
      }
      if (data.token) {
        saveChatToken(slug, data.token);
        setToken(data.token);
      }
      setChat(data.chat);
      setLoaded(true);
      setMessages((current) => merge(current, data.messages, optimisticId));
      const reply = data.messages.find((m) => m.author !== 'customer');
      if (reply) announce(reply.author === 'system' ? reply.text : 'New reply in chat');
    } catch (err) {
      if (isSignedOut(err)) {
        // The session ended elsewhere: the panel starts over as a guest and keeps the text.
        setUnsent(body.text);
        signedOut();
        return;
      }
      setMessages((current) =>
        current.map((m) => (m.id === optimisticId ? { ...m, pending: false, failed: true } : m)),
      );
      if (err?.code === 'CHAT_LIMIT') setError(err.message);
      else if (err?.code === 'CHAT_NOT_AVAILABLE') setError('Chat is turned off for this store.');
      else if (err?.status === 429) setError('You’re sending messages quickly. Wait a moment.');
      else setError('Your message wasn’t sent. Check your connection and try again.');
    } finally {
      setSending(false);
    }
  }

  function send(value) {
    const trimmed = value.trim();
    if (!trimmed || sending) return;
    const clientMessageId = uuid();
    const optimisticId = `tmp-${clientMessageId}`;
    const body = {
      clientMessageId,
      text: trimmed.slice(0, MAX_TEXT),
      page: page.productSlug ? page : { type: page.type },
      cart: lines.map((line) => line.slug).slice(0, 30),
    };
    setMessages((current) => [
      ...current,
      { id: optimisticId, author: 'customer', text: body.text, pending: true, body },
    ]);
    setText('');
    deliver(body, optimisticId);
  }

  function retry(message) {
    setMessages((current) =>
      current.map((m) => (m.id === message.id ? { ...m, pending: true, failed: false } : m)),
    );
    deliver(message.body, message.id);
  }

  /** Runs a chat action; a session that ended elsewhere starts the panel over as a guest. */
  async function attempt(action, failure) {
    try {
      await action();
      setError('');
    } catch (err) {
      if (isSignedOut(err)) signedOut();
      else setError(failure);
    }
  }

  const handoff = () =>
    attempt(async () => {
      const data = await askForPerson(slug, chatRef);
      setChat(data.chat);
      setMessages((current) => merge(current, data.messages));
      announce('A member of the store team will reply here.');
    }, 'Couldn’t reach the store team. Try again.');

  const remove = () =>
    attempt(async () => {
      if (chatRef) await deleteChat(slug, chatRef);
      forget();
      setConfirmDelete(false);
      setMenuOpen(false);
      announce('Chat deleted');
    }, 'Couldn’t delete the chat. Try again.');

  const saveToAccount = () =>
    attempt(async () => {
      setSaveOffer('saving');
      try {
        const data = await attachChat(slug, token);
        saveChatToken(slug, null);
        setToken(null);
        setChat(data.chat);
        setMessages(data.messages);
        announce('Chat saved to your account');
      } finally {
        setSaveOffer('ask');
      }
    }, 'Couldn’t save the chat. Try again.');

  function add(message) {
    const result = addToCart(slug, message.cartProposal.slug, message.cartProposal.quantity);
    if (result === 'added') {
      setAdded((set) => new Set(set).add(message.id));
      announce('Added to cart');
    } else {
      setError(
        result === 'full'
          ? 'Your cart is full.'
          : 'You already have the most allowed of this item.',
      );
    }
  }

  const onNavigate = () => {
    if (mobile) setOpen(false);
  };

  if (onCheckout && !open) return null;

  const offerSave = signedIn && Boolean(token) && chat && !chat.saved && saveOffer !== 'no';
  const suggestions = SUGGESTIONS[page.type] ?? SUGGESTIONS.other;
  const subtitle = people
    ? chat.status === 'human'
      ? 'Chatting with the store team'
      : 'Waiting for the store team'
    : assistant
      ? 'AI shopping assistant'
      : 'Leave a message for the store team';

  return (
    <>
      {!open && (
        <button
          ref={launcherRef}
          type="button"
          className="s-chat-launcher"
          aria-label={unread ? 'Open chat, new reply' : 'Open chat'}
          onClick={() => {
            setOpen(true);
            setUnread(false);
          }}
        >
          <MessageCircle size={23} aria-hidden="true" />
          {unread && <span className="s-chat-dot" aria-hidden="true" />}
        </button>
      )}
      {open && (
        <section
          ref={trapRef}
          role="dialog"
          aria-modal={mobile || undefined}
          aria-labelledby={titleId}
          className="s-chat-panel"
          style={viewport ? { height: viewport.height, top: viewport.top } : undefined}
          onKeyDown={(event) => {
            if (!mobile && event.key === 'Escape') close();
          }}
          tabIndex={-1}
        >
          <header className="flex items-center gap-2 border-b s-rule py-2 pr-2 pl-4">
            <div className="min-w-0 flex-1">
              <h2 id={titleId} className="s-head truncate text-[17px]">
                {store.name}
              </h2>
              <p className="text-[12px] s-muted">{subtitle}</p>
            </div>
            {assistant && chatRef && chat?.status === 'ai' && (
              <button
                type="button"
                className="s-btn-quiet min-h-9! px-3! text-[13px]"
                onClick={handoff}
              >
                Talk to a person
              </button>
            )}
            <div className="relative">
              <button
                type="button"
                className="s-icon-btn"
                aria-label="More chat options"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((value) => !value)}
              >
                <MoreHorizontal size={20} aria-hidden="true" />
              </button>
              {menuOpen && (
                <div className="s-chat-menu" role="group" aria-label="Chat options">
                  <button
                    type="button"
                    onClick={() => {
                      setView('orders');
                      setMenuOpen(false);
                    }}
                  >
                    Check an order
                  </button>
                  {chat && (
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDelete(true);
                        setMenuOpen(false);
                      }}
                    >
                      Delete this chat
                    </button>
                  )}
                </div>
              )}
            </div>
            <button type="button" className="s-icon-btn" aria-label="Close chat" onClick={close}>
              <X size={20} aria-hidden="true" />
            </button>
          </header>

          {confirmDelete && (
            <div className="flex flex-wrap items-center gap-2 border-b s-rule bg-(--s-soft) px-4 py-3 text-[13px]">
              <p className="flex-1">
                {chat?.saved
                  ? 'Delete the chats saved to your account and all their messages?'
                  : 'Delete this chat and all its messages?'}
              </p>
              <button
                type="button"
                className="s-btn-quiet min-h-9!"
                onClick={() => setConfirmDelete(false)}
              >
                Keep
              </button>
              <button type="button" className="s-btn min-h-9!" onClick={remove}>
                Delete
              </button>
            </div>
          )}

          {offerSave && (
            <div
              role="group"
              aria-label="Save this chat"
              className="flex flex-wrap items-center gap-2 border-b s-rule bg-(--s-soft) px-4 py-3 text-[13px]"
            >
              <p className="basis-full">
                You started this chat before signing in. Save it to your account? The store team
                will see your name on it, and it will open only when you’re signed in.
              </p>
              <button
                type="button"
                className="s-btn min-h-9!"
                disabled={saveOffer === 'saving' || sending}
                onClick={saveToAccount}
              >
                Save to my account
              </button>
              <button
                type="button"
                className="s-btn-quiet min-h-9!"
                disabled={saveOffer === 'saving'}
                onClick={() => setSaveOffer('no')}
              >
                Keep separate
              </button>
            </div>
          )}

          {view === 'orders' ? (
            <OrdersView onBack={() => setView('chat')} onNavigate={onNavigate} />
          ) : (
            <>
              <div
                ref={logRef}
                className="flex-1 overflow-y-auto px-4 py-4"
                onScroll={({ currentTarget: log }) => {
                  atEndRef.current = log.scrollHeight - log.scrollTop - log.clientHeight < 48;
                }}
              >
                <p className="mb-4 rounded-(--s-radius-sm) bg-(--s-soft) px-3 py-2.5 text-[12.5px] leading-relaxed s-muted">
                  {assistant
                    ? 'Answers come from an AI assistant that uses this store’s products and policies. It can make mistakes; prices on product cards are current. '
                    : 'The store team reads these messages and replies here. '}
                  {signedIn &&
                    !token &&
                    'This chat is saved to your account, and the store team can see your name. '}
                  Don’t share passwords or payment details.
                  {store.policies?.privacy && (
                    <>
                      {' '}
                      <Link
                        to={`/store/${slug}/pages/privacy`}
                        className="s-link"
                        onClick={onNavigate}
                      >
                        Privacy policy
                      </Link>
                    </>
                  )}
                </p>
                {loadError && (
                  <p className="text-[13px] text-(--s-danger)">
                    Couldn’t load your chat.{' '}
                    <button
                      type="button"
                      className="s-link"
                      onClick={() => {
                        setLoadError(false);
                        setLoaded(false);
                      }}
                    >
                      Try again
                    </button>
                  </p>
                )}
                {messages.length === 0 && !loadError && (
                  <div>
                    <p className="s-head text-[20px]">How can we help?</p>
                    <p className="mt-1 text-[14px] s-muted">
                      Ask about products, prices, delivery or returns, in English or বাংলা.
                    </p>
                    <ul className="mt-4 flex flex-wrap gap-2" aria-label="Suggested questions">
                      {suggestions.map((question) => (
                        <li key={question}>
                          <button
                            type="button"
                            className="s-chip"
                            lang={langOf(question)}
                            onClick={() => send(question)}
                            disabled={sending}
                          >
                            {question}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <ol className="grid gap-4" role="log" aria-live="polite" aria-label="Messages">
                  {messages.map((message) => (
                    <Message
                      key={message.id}
                      message={message}
                      storeName={store.name}
                      added={added.has(message.id)}
                      onAdd={add}
                      onHandoff={handoff}
                      canHandoff={Boolean(chatRef) && chat?.status === 'ai'}
                      onCheckOrder={() => setView('orders')}
                      signedIn={signedIn}
                      onRetry={retry}
                      onNavigate={onNavigate}
                    />
                  ))}
                  {sending &&
                    chat?.status !== 'waiting' &&
                    chat?.status !== 'human' &&
                    assistant && (
                      <li className="flex items-center gap-2 text-[12px] s-muted">
                        <span className="s-typing" aria-hidden="true">
                          <span />
                          <span />
                          <span />
                        </span>
                        Assistant is replying
                      </li>
                    )}
                </ol>
              </div>
              {error && (
                <p className="px-4 pb-1 text-[13px] text-(--s-danger)" role="alert">
                  {error}
                </p>
              )}
              <form
                className="flex items-end gap-2 border-t s-rule p-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  send(text);
                }}
              >
                <label htmlFor={`${titleId}-input`} className="sr-only">
                  Your message
                </label>
                <textarea
                  id={`${titleId}-input`}
                  ref={inputRef}
                  rows={1}
                  value={text}
                  maxLength={MAX_TEXT}
                  enterKeyHint="send"
                  placeholder="Type your question"
                  className="s-field s-chat-input"
                  onChange={(event) => setText(event.target.value)}
                  onKeyDown={(event) => {
                    if (
                      event.key === 'Enter' &&
                      !event.shiftKey &&
                      !event.nativeEvent.isComposing
                    ) {
                      event.preventDefault();
                      send(text);
                    }
                  }}
                />
                <button
                  type="submit"
                  className="s-btn size-11 shrink-0 px-0!"
                  disabled={sending || !text.trim()}
                  aria-label="Send message"
                >
                  <ArrowUp size={20} aria-hidden="true" />
                </button>
              </form>
            </>
          )}
        </section>
      )}
    </>
  );
}
