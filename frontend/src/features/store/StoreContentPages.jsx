import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { useResource } from '../../shared/lib/useResource.js';
import { confirmSubscription, getContent, getPost, unsubscribe } from './contentApi.js';
import { Crumbs } from './Crumbs.jsx';
import { NewsletterForm } from './NewsletterForm.jsx';
import { Done, Failure } from './PublicFields.jsx';
import { useStore, useStoreMeta } from './StoreContext.js';
import { BackToShop, StoreMessage } from './StoreStates.jsx';
import { isMissing } from './storeApi.js';

const day = (iso) => new Date(iso).toLocaleDateString('en-GB', { dateStyle: 'long' });

function Page({ title, children, parent }) {
  const { slug } = useStore();
  return (
    <article className="s-wrap !max-w-[860px] pb-10">
      <Crumbs
        items={[
          { label: 'Home', to: `/store/${slug}` },
          ...(parent ? [parent] : []),
          { label: title },
        ]}
      />
      <h1 className="s-head break-words n-h1-page">{title}</h1>
      {children}
    </article>
  );
}

const Body = ({ text }) => (
  <p className="mt-7 max-w-[68ch] whitespace-pre-line break-words text-[17px] leading-[1.75]">
    {text}
  </p>
);

function Loading({ resource }) {
  const { slug } = useStore();
  if (resource.status === 'loading')
    return (
      <div className="s-wrap grid max-w-3xl gap-4 pt-12" aria-busy="true">
        <div className="s-skel h-10 w-2/3" />
        <div className="s-skel h-24 w-full" />
        <span className="sr-only" role="status">
          Loading
        </span>
      </div>
    );
  return isMissing(resource.error) ? (
    <StoreMessage title="Page not found" action={<BackToShop slug={slug} />} />
  ) : (
    <StoreMessage
      title="This page didn't load"
      action={
        <button type="button" className="s-btn" onClick={resource.reload}>
          Try again
        </button>
      }
    />
  );
}

/** Renders one published section; an empty one says so instead of inventing content. */
function Section({ title, children }) {
  const { store, slug } = useStore();
  useStoreMeta(`${title} | ${store.name}`);
  const resource = useResource(`content:${slug}`, (signal) => getContent(slug, signal));
  if (resource.status !== 'ready') return <Loading resource={resource} />;
  return children(resource.data);
}

const Nothing = ({ what }) => {
  const { store } = useStore();
  return (
    <p className="s-muted mt-6">
      {store.name} hasn&apos;t published {what} yet.
    </p>
  );
};

export function StoreAbout() {
  return (
    <Section title="About">
      {({ about }) => (
        <Page title={about?.title ?? 'About'}>
          {about ? <Body text={about.body} /> : <Nothing what="an About page" />}
        </Page>
      )}
    </Section>
  );
}

export function StoreFaq() {
  return (
    <Section title="Questions and answers">
      {({ faq }) => (
        <Page title="Questions and answers">
          {faq.length ? (
            <div className="n-faq mt-7">
              {faq.map((entry) => (
                <details key={entry.question}>
                  <summary>{entry.question}</summary>
                  <p className="s-muted whitespace-pre-line break-words px-[22px] pb-5 leading-relaxed">
                    {entry.answer}
                  </p>
                </details>
              ))}
            </div>
          ) : (
            <Nothing what="any answers" />
          )}
        </Page>
      )}
    </Section>
  );
}

export function StoreJournal() {
  const { slug } = useStore();
  return (
    <Section title="Journal">
      {({ journal }) => (
        <Page title="Journal">
          {journal.length ? (
            <ul className="mt-7 grid gap-5">
              {journal.map((post) => (
                <li key={post.slug} className="n-panel">
                  <h2 className="s-head break-words text-2xl">
                    <Link to={`/store/${slug}/journal/${post.slug}`} className="hover:underline">
                      {post.title}
                    </Link>
                  </h2>
                  <p className="s-muted mt-1 text-sm">{day(post.publishedAt)}</p>
                  <p className="mt-3 break-words">{post.excerpt}</p>
                </li>
              ))}
            </ul>
          ) : (
            <Nothing what="any journal posts" />
          )}
        </Page>
      )}
    </Section>
  );
}

export function StoreJournalPost() {
  const { store, slug } = useStore();
  const { postSlug } = useParams();
  const resource = useResource(`post:${slug}:${postSlug}`, (signal) =>
    getPost(slug, postSlug, signal),
  );
  const post = resource.data?.post;
  useStoreMeta(`${post?.title ?? 'Journal'} | ${store.name}`);
  if (resource.status !== 'ready') return <Loading resource={resource} />;
  return (
    <Page title={post.title} parent={{ label: 'Journal', to: `/store/${slug}/journal` }}>
      <p className="s-muted mt-3 text-sm">{day(post.publishedAt)}</p>
      <Body text={post.body} />
    </Page>
  );
}

const ACTIONS = {
  confirm: {
    title: 'Confirm your subscription',
    button: 'Confirm subscription',
    done: 'You are subscribed.',
    run: confirmSubscription,
  },
  unsubscribe: {
    title: 'Stop emails',
    button: 'Unsubscribe',
    done: 'Your address has been removed from the list.',
    run: unsubscribe,
  },
};

/** The action is in the URL fragment and needs a press, so opening a link changes nothing. */
function parseHash(hash) {
  const [action, token] = hash.slice(1).split('=');
  return ACTIONS[action] && /^[A-Za-z0-9_-]{43}$/.test(token ?? '') ? { action, token } : null;
}

const IDLE = { busy: false, done: false, failure: '' };

export function StoreNewsletter() {
  const { store, slug } = useStore();
  const { hash, pathname, search } = useLocation();
  const [link, setLink] = useState(() => parseHash(hash));
  const [state, setState] = useState(IDLE);
  // A second emailed link opened on this page changes only the fragment, without a remount.
  const next = parseHash(hash);
  if (next && next.token !== link?.token) {
    setLink(next);
    setState(IDLE);
  }
  useStoreMeta(`Newsletter | ${store.name}`);
  useEffect(() => {
    if (link) window.history.replaceState(window.history.state, '', `${pathname}${search}`);
  }, [link, pathname, search]);

  if (!link)
    return (
      <Page title="Newsletter">
        <p className="s-muted mt-3 mb-6">News from {store.name}, sent only if you confirm.</p>
        <div className="n-panel">
          <NewsletterForm />
        </div>
      </Page>
    );
  const action = ACTIONS[link.action];
  async function run() {
    setState({ busy: true, done: false, failure: '' });
    try {
      await action.run(slug, link.token);
      setState({ busy: false, done: true, failure: '' });
    } catch {
      setState({ busy: false, done: false, failure: 'This link is invalid or has expired.' });
    }
  }
  return (
    <Page title={action.title}>
      <div className="n-panel mt-7 grid max-w-md gap-4">
        {state.done ? (
          <Done>{action.done}</Done>
        ) : (
          <>
            <Failure>{state.failure}</Failure>
            <button
              type="button"
              className="s-btn justify-self-start"
              disabled={state.busy}
              onClick={run}
            >
              {action.button}
            </button>
          </>
        )}
        <Link to={`/store/${slug}`} className="s-link justify-self-start">
          Back to the store
        </Link>
      </div>
    </Page>
  );
}
