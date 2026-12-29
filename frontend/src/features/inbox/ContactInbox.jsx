import { Mail } from 'lucide-react';
import { useState } from 'react';
import { useBusiness } from '../../app/businessContext.js';
import { useResource } from '../../shared/lib/useResource.js';
import { Badge } from '../../shared/ui/Badge.jsx';
import { Button } from '../../shared/ui/Button.jsx';
import { Card, PageHeader } from '../../shared/ui/Card.jsx';
import { Modal } from '../../shared/ui/Dialog.jsx';
import { EmptyState } from '../../shared/ui/states.jsx';
import { useToast } from '../../shared/ui/Toast.jsx';
import { describeAuthError } from '../auth/authErrors.js';
import {
  deleteContactMessage,
  listContactMessages,
  setContactMessageStatus,
} from '../storefront/marketingApi.js';
import { Loaded } from '../storefront/PanelParts.jsx';

/** Messages from the store's contact form. Replies go by email, outside NexOps. */
export function ContactInbox() {
  const { business, role } = useBusiness();
  const canDelete = ['owner', 'manager'].includes(role);
  const [deleting, setDeleting] = useState(null);
  const { toast } = useToast();
  const resource = useResource(`contact-messages:${business.id}`, (s) =>
    listContactMessages(business.id, s),
  );

  async function mark(message, status) {
    try {
      resource.setData(await setContactMessageStatus(business.id, message.id, status));
    } catch (e) {
      toast({ title: describeAuthError(e).message, tone: 'error' });
    }
  }

  async function remove() {
    try {
      resource.setData(await deleteContactMessage(business.id, deleting.id));
      setDeleting(null);
    } catch (e) {
      toast({ title: describeAuthError(e).message, tone: 'error' });
    }
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-4 md:p-6">
      <PageHeader title="Contact messages" desc="Sent from your store's contact page." />
      <Loaded resource={resource} what="Messages">
        {({ messages }) => (
          <Card className="overflow-hidden">
            {messages.length === 0 ? (
              <EmptyState
                icon={<Mail />}
                title="No messages yet"
                body="Messages sent from your store's contact page appear here."
              />
            ) : (
              <ul className="m-0 list-none p-0" aria-label="Contact messages">
                {messages.map((message) => (
                  <li key={message.id} className="border-t border-line px-5 py-4 first:border-t-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="min-w-0 text-[13px] font-semibold break-words">
                        {message.name}
                      </p>
                      <a
                        className="min-w-0 text-[13px] break-all text-primary hover:underline"
                        href={`mailto:${message.email}`}
                      >
                        {message.email}
                      </a>
                      {message.status === 'new' && <Badge tone="warning">New</Badge>}
                    </div>
                    <p className="mt-2 max-w-[75ch] text-[13px] break-words whitespace-pre-line">
                      {message.message}
                    </p>
                    <div className="mt-2 flex items-center gap-3">
                      <span className="text-xs text-muted">
                        {new Date(message.date).toLocaleString('en-GB', {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })}
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => mark(message, message.status === 'new' ? 'done' : 'new')}
                      >
                        {message.status === 'new' ? 'Mark as done' : 'Reopen'}
                      </Button>
                      {canDelete && (
                        <Button size="sm" variant="ghost" onClick={() => setDeleting(message)}>
                          Delete
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
      </Loaded>
      <Modal
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        title="Delete this message?"
        desc="The message and the sender’s contact details are removed for good."
        footer={
          <>
            <Button onClick={() => setDeleting(null)}>Keep message</Button>
            <Button variant="danger" onClick={remove}>
              Delete message
            </Button>
          </>
        }
      />
    </div>
  );
}
