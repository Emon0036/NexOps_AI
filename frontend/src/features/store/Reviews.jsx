import { Star } from 'lucide-react';

export function Stars({ rating, size = 16 }) {
  return (
    <span className="n-stars" role="img" aria-label={`${rating} out of 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          size={size}
          aria-hidden="true"
          fill={n <= Math.round(rating) ? 'currentColor' : 'none'}
        />
      ))}
    </span>
  );
}

const day = (iso) => new Date(iso).toLocaleDateString('en-GB', { dateStyle: 'medium' });

/** One published review; `quote` is the taped-note style of the home page. */
export function ReviewCard({ review, store, quote = false }) {
  return (
    <article className="min-w-0 break-words">
      <Stars rating={review.rating} />
      <p className={`mt-2 whitespace-pre-line ${quote ? 'n-quote' : 'leading-relaxed'}`}>
        {review.body}
      </p>
      <div className="mt-4 flex items-center gap-3">
        <span className="n-avatar" aria-hidden="true">
          {[...review.name][0]?.toUpperCase()}
        </span>
        <p className="s-muted min-w-0 text-sm">
          {review.name}, verified buyer, {day(review.date)}
          {review.product && <>. Bought {review.product}</>}
        </p>
      </div>
      {review.response && (
        <div className="mt-4 rounded-[14px_14px_14px_5px] border-[1.5px] border-dashed border-(--n-field-line) p-4 text-sm">
          <p className="font-bold">Reply from {store}</p>
          <p className="whitespace-pre-line">{review.response}</p>
        </div>
      )}
    </article>
  );
}
