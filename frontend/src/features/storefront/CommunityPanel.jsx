import { MessageSquare } from 'lucide-react';
import { useState } from 'react';
import { useResource } from '../../shared/lib/useResource.js';
import { Badge } from '../../shared/ui/Badge.jsx';
import { Button } from '../../shared/ui/Button.jsx';
import { Card } from '../../shared/ui/Card.jsx';
import { Field, Textarea } from '../../shared/ui/form.jsx';
import { EmptyState } from '../../shared/ui/states.jsx';
import { useToast } from '../../shared/ui/Toast.jsx';
import { describeAuthError } from '../auth/authErrors.js';
import { Loaded, PanelHeading } from './PanelParts.jsx';
import { listQuestions, listReviews, updateQuestion, updateReview } from './marketingApi.js';

const STATUS = {
  pending: { label: 'Waiting', tone: 'warning' },
  published: { label: 'Published', tone: 'success' },
  hidden: { label: 'Hidden', tone: 'neutral' },
};

function Item({ item, canModerate, replyField, replyLabel, onUpdate, children }) {
  const [reply, setReply] = useState(item[replyField] ?? '');
  const state = STATUS[item.status];
  return (
    <li className="grid gap-3 border-t border-line px-5 py-4 first:border-t-0">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 text-[13px] font-medium break-words">{item.product}</p>
        <Badge tone={state.tone}>{state.label}</Badge>
      </div>
      {children}
      {canModerate && (
        <>
          <Field label={replyLabel} optional>
            {(ids) => (
              <Textarea
                {...ids}
                rows={2}
                maxLength={1000}
                value={reply}
                onChange={(e) => setReply(e.target.value)}
              />
            )}
          </Field>
          <div className="flex flex-wrap gap-2">
            {item.status !== 'published' && (
              <Button
                size="sm"
                variant="primary"
                onClick={() =>
                  onUpdate({ status: 'published', [replyField]: reply.trim() || null })
                }
              >
                Publish
              </Button>
            )}
            {item.status !== 'hidden' && (
              <Button size="sm" variant="secondary" onClick={() => onUpdate({ status: 'hidden' })}>
                Hide
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => onUpdate({ [replyField]: reply.trim() || null })}
            >
              Save reply
            </Button>
          </div>
        </>
      )}
    </li>
  );
}

function Queue({ title, hint, resource, field, empty, render }) {
  return (
    <Loaded resource={resource} what={title}>
      {(data) => (
        <Card className="overflow-hidden">
          <PanelHeading title={title}>{hint}</PanelHeading>
          {data[field].length === 0 ? (
            <EmptyState icon={<MessageSquare />} title={empty} headingLevel="h3" />
          ) : (
            <ul className="m-0 list-none p-0" aria-label={title}>
              {data[field].map(render)}
            </ul>
          )}
        </Card>
      )}
    </Loaded>
  );
}

export function CommunityPanel({ businessId, canModerate }) {
  const { toast } = useToast();
  const reviews = useResource(`store-reviews:${businessId}`, (s) => listReviews(businessId, s));
  const questions = useResource(`store-questions:${businessId}`, (s) =>
    listQuestions(businessId, s),
  );

  const update = (resource, action) => async (body) => {
    try {
      resource.setData(await action(body));
      toast({ title: 'Saved' });
    } catch (e) {
      toast({ title: describeAuthError(e).message, tone: 'error' });
    }
  };

  return (
    <div className="grid gap-5">
      <Queue
        title="Reviews"
        hint="Each one comes from a delivered order. Publish, reply or hide it; the text cannot be edited."
        resource={reviews}
        field="reviews"
        empty="No reviews yet"
        render={(review) => (
          <Item
            key={review.id}
            item={review}
            canModerate={canModerate}
            replyField="response"
            replyLabel="Your reply"
            onUpdate={update(reviews, (body) => updateReview(businessId, review.id, body))}
          >
            <p className="text-[13px] break-words whitespace-pre-line">
              <span className="font-medium">{review.rating} out of 5.</span> {review.body}
            </p>
            <p className="text-xs text-muted">From {review.name}</p>
          </Item>
        )}
      />
      <Queue
        title="Product questions"
        hint="Shoppers see a question only after you publish it."
        resource={questions}
        field="questions"
        empty="No questions yet"
        render={(q) => (
          <Item
            key={q.id}
            item={q}
            canModerate={canModerate}
            replyField="answer"
            replyLabel="Your answer"
            onUpdate={update(questions, (body) => updateQuestion(businessId, q.id, body))}
          >
            <p className="text-[13px] break-words">{q.question}</p>
            <p className="text-xs text-muted">From {q.name}</p>
          </Item>
        )}
      />
    </div>
  );
}
