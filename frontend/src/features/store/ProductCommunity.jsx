import { askQuestion } from './contentApi.js';
import { Done, Failure, Honeypot, TextField } from './PublicFields.jsx';
import { ReviewCard, Stars } from './Reviews.jsx';
import { useStore } from './StoreContext.js';
import { usePublicForm } from './usePublicForm.js';

function AskForm({ productSlug }) {
  const { slug } = useStore();
  const form = usePublicForm({ name: '', question: '', website: '' }, (values) =>
    askQuestion(slug, productSlug, values),
  );
  if (form.result)
    return <Done>Thanks. Your question appears here once the store has reviewed it.</Done>;
  return (
    <form onSubmit={form.submit} className="grid gap-4" noValidate>
      <TextField
        label="Name shown with your question"
        autoComplete="given-name"
        maxLength={60}
        value={form.values.name}
        onChange={form.set('name')}
        error={form.errors.name}
        required
      />
      <TextField
        label="Your question"
        multiline
        maxLength={500}
        value={form.values.question}
        onChange={form.set('question')}
        error={form.errors.question}
        required
      />
      <Honeypot value={form.values.website} onChange={form.set('website')} />
      <Failure>{form.failure}</Failure>
      <button type="submit" className="s-btn-quiet justify-self-start" disabled={form.busy}>
        {form.busy ? 'Sending…' : 'Ask question'}
      </button>
    </form>
  );
}

function Waiting({ community }) {
  if (community.status === 'loading') return <div className="s-skel h-24" aria-busy="true" />;
  return (
    <p className="s-muted">
      Reviews and questions didn&apos;t load.{' '}
      <button type="button" className="s-link" onClick={community.reload}>
        Try again
      </button>
    </p>
  );
}

/** How the ratings on this page are spread, counted from the reviews it lists. */
function Spread({ reviews }) {
  return (
    <div className="max-w-[420px]" aria-hidden="true">
      {[5, 4, 3, 2, 1].map((n) => {
        const count = reviews.filter((r) => r.rating === n).length;
        return (
          <div key={n} className="n-bar-row">
            <span>{n} ★</span>
            <div className="n-bar">
              <i style={{ width: `${(count / reviews.length) * 100}%` }} />
            </div>
            <span className="s-muted">{count}</span>
          </div>
        );
      })}
    </div>
  );
}

/** Published reviews of one product. */
export function ProductReviews({ community }) {
  const { store } = useStore();
  if (community.status !== 'ready') return <Waiting community={community} />;
  const { rating, reviews = [] } = community.data;
  if (!rating.count)
    return (
      <p className="s-muted">
        No reviews yet. Buyers can write one from their order tracking page after delivery.
      </p>
    );
  return (
    <>
      <div className="grid items-center gap-6 md:grid-cols-[auto_1fr] md:gap-12">
        <div>
          <p className="s-head text-[44px]" aria-hidden="true">
            {rating.average}
          </p>
          <Stars rating={rating.average} size={18} />
          <p className="s-muted mt-1 text-sm">
            {rating.average} from {rating.count} verified {rating.count === 1 ? 'buyer' : 'buyers'}
          </p>
        </div>
        {/* The bars count the listed reviews, so they show only when every review is listed. */}
        {reviews.length === rating.count && <Spread reviews={reviews} />}
      </div>
      <ul className="n-dashed mt-6">
        {reviews.map((review) => (
          <li key={review.id}>
            <ReviewCard review={review} store={store.name} />
          </li>
        ))}
      </ul>
    </>
  );
}

/** Published questions, and the form to ask one. */
export function ProductQuestions({ community, productSlug }) {
  const { store } = useStore();
  if (community.status !== 'ready') return <Waiting community={community} />;
  const { questions = [] } = community.data;
  return (
    <div className="grid gap-10 lg:grid-cols-2">
      {questions.length > 0 ? (
        <ul className="n-dashed min-w-0">
          {questions.map((q) => (
            <li key={q.id} className="break-words">
              <p className="font-bold">{q.question}</p>
              <p className="s-muted text-sm">Asked by {q.name}</p>
              <p className="mt-2 whitespace-pre-line">
                {q.answer ? `${store.name}: ${q.answer}` : 'Waiting for an answer.'}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="s-muted">No questions yet. The store answers here once it has read yours.</p>
      )}
      <AskForm productSlug={productSlug} />
    </div>
  );
}
