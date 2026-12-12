import { Bot } from 'lucide-react';
import { Link } from 'react-router';
import { useBusiness } from '../../app/businessContext.js';
import { useResource } from '../../shared/lib/useResource.js';
import { Badge } from '../../shared/ui/Badge.jsx';
import { InstagramMark, MessengerMark, ProviderTile } from '../../shared/ui/brand.jsx';
import { Button } from '../../shared/ui/Button.jsx';
import { Card, PageHeader } from '../../shared/ui/Card.jsx';
import { PreviewNotice } from '../../shared/ui/states.jsx';
import { getChannels } from '../inbox/messengerApi.js';
import { useConnectFacebook } from './useConnectFacebook.js';

const GROUPS = [
  {
    title: 'Messaging',
    items: [
      { name: 'Facebook Messenger', live: true },
      {
        name: 'Instagram Direct',
        desc: 'Instagram messages in the same inbox.',
        icon: <InstagramMark className="size-10" />,
        status: 'deferred',
      },
      {
        name: 'WhatsApp Business',
        desc: 'WhatsApp conversations and order updates.',
        icon: <ProviderTile label="WA" color="#25D366" />,
        status: 'deferred',
      },
    ],
  },
  {
    title: 'AI',
    items: [
      {
        name: 'Qwen AI',
        desc: 'Reply suggestions and business questions. Every reply needs human approval.',
        icon: (
          <span
            className="grid size-10 place-items-center rounded-[10px] bg-primary-subtle text-primary"
            aria-hidden="true"
          >
            <Bot className="size-5" />
          </span>
        ),
        status: 'not-configured',
      },
    ],
  },
  {
    title: 'Payments & delivery',
    items: [
      {
        name: 'bKash',
        desc: 'Collect mobile payments.',
        icon: <ProviderTile label="bK" color="#E2136E" />,
        status: 'deferred',
      },
      {
        name: 'Nagad',
        desc: 'Collect mobile payments.',
        icon: <ProviderTile label="N" color="#EC1C24" />,
        status: 'deferred',
      },
      {
        name: 'SSLCOMMERZ',
        desc: 'Card and online payments.',
        icon: <ProviderTile label="SSL" color="#1E4E9A" className="text-[10px]" />,
        status: 'deferred',
      },
      {
        name: 'Steadfast Courier',
        desc: 'Book deliveries and track parcels.',
        icon: <ProviderTile label="SF" color="#0F9D58" />,
        status: 'deferred',
      },
      {
        name: 'Pathao Courier',
        desc: 'Book deliveries and track parcels.',
        icon: <ProviderTile label="P" color="#E5262A" />,
        status: 'deferred',
      },
    ],
  },
];

const STATUS = {
  'not-configured': ['Not configured', 'The AI provider is set up in a later phase'],
  deferred: ['Deferred', 'Planned after the MVP'],
};

/** The one real integration: its state comes from the channels API, never from fixtures. */
function MessengerCard() {
  const { business } = useBusiness();
  const channels = useResource(`integrations:channels:${business.id}`, (signal) =>
    getChannels(business.id, signal),
  );
  const facebook = useConnectFacebook(business.id);
  const list = channels.status === 'ready' ? channels.data.channels : [];
  const connected = list.filter((channel) => channel.status === 'connected');
  const invalid = list.some((channel) => channel.status === 'invalid');
  const oauthAvailable = channels.status === 'ready' && channels.data.oauthAvailable;

  let badge = <Badge>Checking…</Badge>;
  if (channels.status === 'error') badge = <Badge tone="danger">Status unavailable</Badge>;
  else if (connected.length > 0) {
    badge = (
      <Badge tone="success" dot>
        Connected
      </Badge>
    );
  } else if (invalid) badge = <Badge tone="warning">Needs reconnecting</Badge>;
  else if (channels.status === 'ready') badge = <Badge>Not connected</Badge>;

  return (
    <Card className="flex h-full flex-col p-4">
      <div className="flex items-start justify-between gap-3">
        <MessengerMark className="size-10" />
        {badge}
      </div>
      <h3 className="mt-3 text-[14px] font-semibold">Facebook Messenger</h3>
      <p className="mt-1 flex-1 text-xs text-muted">
        {connected.length > 0
          ? connected
              .map(
                (channel) =>
                  `${channel.pageName}${channel.webhookSubscribed ? '' : ' (webhooks not subscribed; use Sync)'}`,
              )
              .join(', ')
          : 'Receive Page messages in the inbox and reply after human review.'}
      </p>
      {facebook.error && (
        <p role="alert" className="mt-2 text-xs text-danger">
          {facebook.error.message}
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        {oauthAvailable ? (
          <Button
            size="sm"
            variant={connected.length > 0 ? 'secondary' : 'primary'}
            loading={facebook.starting}
            onClick={facebook.connect}
          >
            {connected.length > 0 || invalid ? 'Reconnect with Facebook' : 'Connect with Facebook'}
          </Button>
        ) : (
          <Button
            size="sm"
            unavailable="Facebook login is not configured on the server"
            aria-label="Connect Facebook Messenger"
          >
            Connect
          </Button>
        )}
        {connected.length > 0 && (
          <Link
            to={`/app/${business.id}/inbox`}
            className="inline-flex h-8 items-center px-2.5 text-[13px] text-muted hover:text-fg"
          >
            Open inbox
          </Link>
        )}
      </div>
    </Card>
  );
}

export default function IntegrationsPage() {
  return (
    <>
      <PageHeader
        title="Integrations"
        desc="Connect the channels and services this business uses."
      />
      <PreviewNotice className="mb-6">
        Facebook Messenger connects through Facebook login. The AI provider is planned for an
        upcoming phase; the others are deferred until after the MVP.
      </PreviewNotice>
      <div className="space-y-8">
        {GROUPS.map((group) => (
          <section key={group.title} aria-labelledby={`group-${group.title}`}>
            <h2 id={`group-${group.title}`} className="mb-3 text-sm font-semibold">
              {group.title}
            </h2>
            <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {group.items.map((item) => {
                if (item.live) {
                  return (
                    <li key={item.name}>
                      <MessengerCard />
                    </li>
                  );
                }
                const [label, reason] = STATUS[item.status];
                return (
                  <li key={item.name}>
                    <Card className="flex h-full flex-col p-4">
                      <div className="flex items-start justify-between gap-3">
                        {item.icon}
                        <Badge>{label}</Badge>
                      </div>
                      <h3 className="mt-3 text-[14px] font-semibold">{item.name}</h3>
                      <p className="mt-1 flex-1 text-xs text-muted">{item.desc}</p>
                      <div className="mt-4">
                        <Button size="sm" unavailable={reason} aria-label={`Connect ${item.name}`}>
                          Connect
                        </Button>
                      </div>
                    </Card>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
