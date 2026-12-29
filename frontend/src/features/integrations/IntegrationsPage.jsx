import { ExternalStores } from './ExternalStores.jsx';
import { Bot } from 'lucide-react';
import { Link } from 'react-router';
import { useBusiness } from '../../app/businessContext.js';
import { useResource } from '../../shared/lib/useResource.js';
import { Badge } from '../../shared/ui/Badge.jsx';
import { InstagramMark, MessengerMark, ProviderTile } from '../../shared/ui/brand.jsx';
import { Button } from '../../shared/ui/Button.jsx';
import { Card, PageHeader } from '../../shared/ui/Card.jsx';
import { PreviewNotice } from '../../shared/ui/states.jsx';
import { getAiSettings } from '../ai/aiApi.js';
import { getChannels } from '../inbox/messengerApi.js';
import { useConnectFacebook } from './useConnectFacebook.js';

const GROUPS = [
  {
    title: 'Messaging',
    items: [
      { name: 'Facebook Messenger', live: 'messenger' },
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
    items: [{ name: 'AI assistant', live: 'ai' }],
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
      <h3 className="mt-3 text-[14.5px] font-bold">Facebook Messenger</h3>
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

/** The AI provider's real state, from the server configuration (never from fixtures). */
function AiCard() {
  const { business } = useBusiness();
  const ai = useResource(`integrations:ai:${business.id}`, (signal) =>
    getAiSettings(business.id, signal),
  );
  const provider = ai.status === 'ready' ? ai.data.provider : null;
  let badge = <Badge>Checking…</Badge>;
  if (ai.status === 'error') badge = <Badge tone="danger">Status unavailable</Badge>;
  else if (provider?.available)
    badge = (
      <Badge tone="success" dot>
        Ready
      </Badge>
    );
  else if (provider) badge = <Badge>Not configured</Badge>;

  return (
    <Card className="flex h-full flex-col p-4">
      <div className="flex items-start justify-between gap-3">
        <span
          className="grid size-10 place-items-center rounded-[10px] bg-primary-subtle text-primary"
          aria-hidden="true"
        >
          <Bot className="size-5" />
        </span>
        {badge}
      </div>
      <h3 className="mt-3 text-[14.5px] font-bold">AI assistant</h3>
      <p className="mt-1 flex-1 text-xs text-muted">
        {provider?.available
          ? `Runs on ${provider.name}. Reply suggestions and store chat answers; Messenger replies need human approval unless auto-pilot is on.`
          : 'Reply suggestions and store chat answers. The server administrator adds an AI provider key to turn it on.'}
      </p>
      <div className="mt-4">
        <Link
          to={`/app/${business.id}/ai`}
          className="inline-flex h-8 items-center text-[13px] font-medium text-primary hover:underline"
        >
          Open AI settings
        </Link>
      </div>
    </Card>
  );
}

export default function IntegrationsPage() {
  const { business } = useBusiness();
  return (
    <>
      <PageHeader
        title="Integrations"
        desc="Connect the channels and services this business uses."
      />
      <ExternalStores key={business.id} businessId={business.id} />
      <PreviewNotice className="mb-6">
        Messenger connects through Facebook login. Shopify is not connected. Payment and delivery
        connections are not active: orders are cash on delivery, and staff record payments.
      </PreviewNotice>
      <div className="space-y-8">
        {GROUPS.map((group) => (
          <section key={group.title} aria-labelledby={`group-${group.title}`}>
            <h2
              id={`group-${group.title}`}
              className="mb-3 font-head text-[17px] leading-snug font-semibold"
            >
              {group.title}
            </h2>
            <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {group.items.map((item) => {
                if (item.live) {
                  return (
                    <li key={item.name}>{item.live === 'ai' ? <AiCard /> : <MessengerCard />}</li>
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
                      <h3 className="mt-3 text-[14.5px] font-bold">{item.name}</h3>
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
