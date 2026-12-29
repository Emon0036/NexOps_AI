import { BarChart3, MailPlus, ShieldCheck, UsersRound } from 'lucide-react';
import { Link } from 'react-router';
import { useBusiness } from '../../app/businessContext.js';
import { businessPath } from '../../app/navigation.js';
import { canOpen, ROLE_DESCRIPTIONS, ROLE_LABELS } from '../../app/permissions.js';
import { useAuth } from '../auth/authContext.js';
import { getOverview } from '../businesses/businessApi.js';
import { getChannels } from '../inbox/messengerApi.js';
import { formatBDT, formatNumber } from '../../shared/lib/format.js';
import { useResource } from '../../shared/lib/useResource.js';
import { Badge } from '../../shared/ui/Badge.jsx';
import { MessengerMark } from '../../shared/ui/brand.jsx';
import { Button } from '../../shared/ui/Button.jsx';
import { Card, CardHeader, PageHeader } from '../../shared/ui/Card.jsx';
import { Stat } from '../../shared/ui/display.jsx';
import { EmptyState, ErrorState, Skeleton } from '../../shared/ui/states.jsx';
import { InventoryAlerts } from '../inventory/InventoryAlerts.jsx';

function greeting(hour = new Date().getHours()) {
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

const link = 'font-medium text-primary hover:underline';

const CHANNEL_STATUS = {
  connected: { tone: 'success', label: 'Connected' },
  invalid: { tone: 'warning', label: 'Reconnect needed' },
};

function ChannelRows({ business, role, channels }) {
  if (channels.status === 'loading') {
    return (
      <li aria-busy="true">
        <Skeleton className="h-[58px]" />
      </li>
    );
  }
  if (channels.status === 'error') {
    return (
      <li className="flex items-center gap-3 rounded-ui border border-line p-3 text-xs text-muted">
        <span className="min-w-0 flex-1">The channel status couldn&apos;t be loaded.</span>
        <Button variant="secondary" size="sm" onClick={channels.reload}>
          Try again
        </Button>
      </li>
    );
  }
  const pages = channels.data.channels;
  if (pages.length === 0) {
    return (
      <li className="flex items-center gap-3 rounded-ui border border-line p-3">
        <MessengerMark className="size-6" />
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-medium">Facebook Messenger</span>
          <span className="block text-xs text-muted">
            {canOpen(role, 'integrations') ? (
              <Link to={businessPath(business.id, 'integrations')} className={link}>
                Connect a Facebook Page
              </Link>
            ) : (
              'The owner can connect a Facebook Page'
            )}
          </span>
        </span>
        <Badge>Not connected</Badge>
      </li>
    );
  }
  return pages.map((page) => {
    const status = CHANNEL_STATUS[page.status] ?? CHANNEL_STATUS.invalid;
    return (
      <li key={page.id} className="flex items-center gap-3 rounded-ui border border-line p-3">
        <MessengerMark className="size-6" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium">{page.pageName}</span>
          <span className="block text-xs text-muted">
            {page.webhookSubscribed
              ? 'Facebook Messenger · live messages on'
              : 'Facebook Messenger · webhooks not subscribed'}
          </span>
        </span>
        <Badge tone={status.tone} dot>
          {status.label}
        </Badge>
      </li>
    );
  });
}

function ChannelsCard({ business, role }) {
  const channels = useResource(`channels:${business.id}`, (signal) =>
    getChannels(business.id, signal),
  );
  return (
    <Card>
      <CardHeader title="Connected channels" desc="Where customer messages come from" />
      <ul className="space-y-2 px-5 pb-5" aria-label="Connected channels">
        <ChannelRows business={business} role={role} channels={channels} />
        <li className="flex items-center gap-3 rounded-ui border border-dashed border-line p-3 text-muted">
          <span className="min-w-0 flex-1 text-xs">Instagram, WhatsApp, payments and couriers</span>
          <Badge>Deferred</Badge>
        </li>
      </ul>
    </Card>
  );
}

function Figures({ business, role, overview }) {
  const teamLink = canOpen(role, 'team') ? (
    <Link to={businessPath(business.id, 'team')} className={link}>
      View team
    </Link>
  ) : null;
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      <Stat
        label="Active team members"
        icon={<UsersRound />}
        value={formatNumber(overview.counts.activeMembers)}
        foot={teamLink}
      />
      {overview.counts.pendingInvitations !== undefined && (
        <Stat
          label="Pending invitations"
          icon={<MailPlus />}
          value={formatNumber(overview.counts.pendingInvitations)}
          foot={teamLink}
        />
      )}
      <Stat
        label="Your role"
        icon={<ShieldCheck />}
        value={ROLE_LABELS[role]}
        foot={<span className="line-clamp-1">{ROLE_DESCRIPTIONS[role]}</span>}
      />
      {overview.counts.products !== undefined && (
        <Stat label="Products" value={formatNumber(overview.counts.products)} />
      )}
      {overview.counts.customers !== undefined && (
        <Stat label="Customers" value={formatNumber(overview.counts.customers)} />
      )}
      {overview.counts.orders !== undefined && (
        <Stat label="Orders" value={formatNumber(overview.counts.orders)} />
      )}
      {overview.counts.revenue !== undefined && (
        <Stat label="Paid revenue" value={formatBDT(overview.counts.revenue)} />
      )}
    </div>
  );
}

export default function OverviewPage() {
  const { user } = useAuth();
  const { business, role } = useBusiness();
  const firstName = (user?.name ?? '').split(' ')[0];
  const overview = useResource(`overview:${business.id}`, (signal) =>
    getOverview(business.id, signal),
  );

  return (
    <>
      <PageHeader
        title={
          <>
            {greeting()}, <em className="font-accent text-primary">{firstName}</em>
          </>
        }
        desc={`Here’s what’s happening across ${business.name}.`}
      />
      {overview.status === 'loading' && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true">
          <span className="sr-only" role="status">
            Loading overview…
          </span>
          <Skeleton className="h-[104px]" />
          <Skeleton className="h-[104px]" />
          <Skeleton className="h-[104px]" />
        </div>
      )}
      {overview.status === 'error' && (
        <Card>
          {overview.error?.status === 404 ? (
            <EmptyState
              icon={<ShieldCheck />}
              title="You no longer have access"
              body="Your membership in this business has ended."
              action={
                <Link to="/businesses" className={link}>
                  View your businesses
                </Link>
              }
            />
          ) : (
            <ErrorState
              body="The overview couldn't be loaded. Check your connection and try again."
              action={<Button onClick={overview.reload}>Try again</Button>}
            />
          )}
        </Card>
      )}
      {overview.status === 'ready' && (
        <Figures business={business} role={role} overview={overview.data} />
      )}

      {overview.status === 'ready' && (
        <Card className="mt-4">
          <EmptyState
            icon={<BarChart3 />}
            title="Operational figures are live"
            body="Products, customers, orders and available financial totals come from this business."
          />
        </Card>
      )}
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {['owner', 'manager'].includes(role) && <InventoryAlerts businessId={business.id} />}
        {['owner', 'manager'].includes(role) && <ChannelsCard business={business} role={role} />}
      </div>
    </>
  );
}
