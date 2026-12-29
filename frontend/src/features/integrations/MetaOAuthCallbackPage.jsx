import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { MessengerMark, NexLogo } from '../../shared/ui/brand.jsx';
import { Button } from '../../shared/ui/Button.jsx';
import { Card } from '../../shared/ui/Card.jsx';
import { EmptyState, ErrorState } from '../../shared/ui/states.jsx';
import { useToast } from '../../shared/ui/Toast.jsx';
import { completeMetaOAuth, selectMetaPage } from '../inbox/messengerApi.js';

const STATE_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** Reads what Meta put on the redirect: a code, or the error it sends on cancel/decline. */
function readRedirect(search) {
  const params = new URLSearchParams(search);
  const state = params.get('state') ?? '';
  if (!STATE_PATTERN.test(state)) return null;
  const code = params.get('code');
  if (code) return { state, code: code.slice(0, 2048) };
  const error = params.get('error');
  if (!error) return null;
  return {
    state,
    error: error.slice(0, 100),
    ...(params.get('error_reason')
      ? { errorReason: params.get('error_reason').slice(0, 500) }
      : {}),
    ...(params.get('error_description')
      ? { errorDescription: params.get('error_description').slice(0, 500) }
      : {}),
  };
}

// One exchange per state, even if React runs the effect twice (StrictMode) or the page remounts.
const exchanges = new Map();
function exchangeOnce(redirect) {
  if (!exchanges.has(redirect.state)) exchanges.set(redirect.state, completeMetaOAuth(redirect));
  return exchanges.get(redirect.state);
}

const CONNECTION_NOTE = {
  this_business: 'Already connected to this business. Choosing it refreshes the connection.',
  other: 'Connected to another business. Disconnect it there first.',
};

function PagePicker({ result }) {
  const navigate = useNavigate();
  const { toast } = useToast();
  const selectable = result.pages.filter((page) => page.connection !== 'other');
  const [pageId, setPageId] = useState(selectable.length === 1 ? selectable[0].id : '');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(null);

  async function submit(event) {
    event.preventDefault();
    if (!pageId) return;
    setPending(true);
    setError(null);
    try {
      const { channel } = await selectMetaPage(result.businessId, result.flowId, pageId);
      toast({
        title: `${channel.pageName} connected`,
        body: channel.webhookSubscribed
          ? 'New messages will arrive in the inbox.'
          : 'Meta did not confirm the webhook subscription. Use Sync to load messages.',
        tone: channel.webhookSubscribed ? 'success' : 'info',
      });
      navigate(`/app/${result.businessId}/inbox`, { replace: true });
    } catch (caught) {
      setError(caught);
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className="p-6">
      <fieldset>
        <legend className="text-[15px] font-semibold">Choose the Page for this business</legend>
        <p className="mt-1 text-[13px] text-muted">
          Facebook returned the Pages you can message from. Connecting subscribes the Page to
          message webhooks. Page tokens stay encrypted on the server.
        </p>
        <ul className="mt-4 space-y-2">
          {result.pages.map((page) => {
            const disabled = page.connection === 'other';
            const noteId = `page-note-${page.id}`;
            return (
              <li key={page.id}>
                <label
                  className={`flex items-start gap-3 rounded-ui border border-line p-3 ${disabled ? 'opacity-60' : 'cursor-pointer hover:bg-surface-2'}`}
                >
                  <input
                    type="radio"
                    name="page"
                    value={page.id}
                    checked={pageId === page.id}
                    disabled={disabled}
                    onChange={() => setPageId(page.id)}
                    aria-describedby={CONNECTION_NOTE[page.connection] ? noteId : undefined}
                    className="mt-0.5"
                  />
                  <span>
                    <span className="block text-[13px] font-medium">{page.name}</span>
                    {CONNECTION_NOTE[page.connection] && (
                      <span id={noteId} className="block text-xs text-muted">
                        {CONNECTION_NOTE[page.connection]}
                      </span>
                    )}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </fieldset>
      {selectable.length === 0 && (
        <div role="status" className="mt-4 rounded-ui border border-line bg-surface-2 p-3">
          <p className="text-[13px] font-medium">No Page is free to connect</p>
          <p className="mt-1 text-[13px] text-muted">
            Each Facebook Page can be connected to only one NexOps business, so its messages reach
            the right inbox. To use one of these Pages here, an owner of the business it is
            connected to must disconnect it under Integrations first. Or sign in to Facebook with an
            account that manages a different Page.
          </p>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-3 text-[13px] text-danger">
          {error.message}
        </p>
      )}
      <div className="mt-5 flex flex-wrap gap-2">
        <Button type="submit" variant="primary" loading={pending} disabled={!pageId}>
          Connect Page
        </Button>
        <Link
          to={`/app/${result.businessId}/integrations`}
          className="inline-flex h-9 items-center px-3 text-[13px] text-muted hover:text-fg"
        >
          Cancel
        </Link>
      </div>
    </form>
  );
}

function BackLink({ businessId }) {
  return (
    <Link
      to={businessId ? `/app/${businessId}/integrations` : '/businesses'}
      className="inline-flex h-10 items-center rounded-full border-[1.5px] border-line-strong bg-surface px-5 text-[13.5px] font-bold hover:border-fg hover:bg-primary-subtle hover:text-primary"
    >
      {businessId ? 'Back to Integrations' : 'Back to businesses'}
    </Link>
  );
}

function Outcome({ result }) {
  if (result.outcome === 'authorized') return <PagePicker result={result} />;
  const back = <BackLink businessId={result.businessId} />;
  if (result.outcome === 'declined') {
    return (
      <EmptyState
        icon={<MessengerMark className="size-6" />}
        title="Facebook connection cancelled"
        body="No Page was connected. You can try again whenever you are ready."
        action={back}
      />
    );
  }
  if (result.outcome === 'permissions_missing') {
    return (
      <EmptyState
        icon={<MessengerMark className="size-6" />}
        title="Some permissions were not granted"
        body={`The inbox needs every requested permission. Missing: ${result.missingPermissions.join(', ')}. Try again and allow them all.`}
        action={back}
      />
    );
  }
  return (
    <EmptyState
      icon={<MessengerMark className="size-6" />}
      title="No Pages you can message from"
      body="Facebook returned no Pages where your account can send messages. Check your Page role, then try again."
      action={back}
    />
  );
}

/** Where Meta sends the owner back after login. Relays the result to the API exactly once. */
export default function MetaOAuthCallbackPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const [redirect] = useState(() => readRedirect(location.search));
  const [result, setResult] = useState(redirect ? { status: 'loading' } : { status: 'invalid' });

  useEffect(() => {
    // Take the code and state out of the address bar and history right away.
    if (location.search) navigate(location.pathname, { replace: true });
  }, [location.search, location.pathname, navigate]);

  useEffect(() => {
    if (!redirect) return undefined;
    let current = true;
    exchangeOnce(redirect).then(
      (data) => current && setResult({ status: 'ready', data }),
      (error) => current && setResult({ status: 'error', error }),
    );
    return () => {
      current = false;
    };
  }, [redirect]);

  let content;
  if (result.status === 'loading') {
    content = (
      <p role="status" className="p-6 text-center text-[13px] text-muted">
        Finishing the Facebook connection…
      </p>
    );
  } else if (result.status === 'invalid') {
    content = (
      <ErrorState
        title="This connection link is incomplete"
        body="Start the Facebook connection again from Integrations."
        action={<BackLink />}
      />
    );
  } else if (result.status === 'error') {
    content = (
      <ErrorState
        title="Facebook connection failed"
        body={result.error.message}
        action={<BackLink />}
      />
    );
  } else {
    content = <Outcome result={result.data} />;
  }

  return (
    <div className="min-h-full bg-bg">
      <header className="flex h-16 items-center border-b border-line bg-surface px-6">
        <NexLogo />
      </header>
      <main className="mx-auto max-w-xl px-4 py-10">
        <h1 className="mb-4 text-lg font-semibold">Connect Facebook Messenger</h1>
        <Card>{content}</Card>
      </main>
    </div>
  );
}
