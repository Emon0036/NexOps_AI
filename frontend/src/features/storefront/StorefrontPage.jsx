import { Copy, ExternalLink } from 'lucide-react';
import { useState } from 'react';
import { useBusiness } from '../../app/businessContext.js';
import { describeAuthError } from '../auth/authErrors.js';
import { useResource } from '../../shared/lib/useResource.js';
import { Badge } from '../../shared/ui/Badge.jsx';
import { Button } from '../../shared/ui/Button.jsx';
import { Card, PageHeader } from '../../shared/ui/Card.jsx';
import { ErrorState, PageSkeleton } from '../../shared/ui/states.jsx';
import { Tabs } from '../../shared/ui/Tabs.jsx';
import { useToast } from '../../shared/ui/Toast.jsx';
import { CollectionsPanel } from './CollectionsPanel.jsx';
import { CommunityPanel } from './CommunityPanel.jsx';
import { ContentPanel } from './ContentPanel.jsx';
import { PromotionsPanel } from './PromotionsPanel.jsx';
import { StoreEditor } from './editor/StoreEditor.jsx';
import { PagesPanel } from './PagesPanel.jsx';
import { SharedItems } from './SharedItems.jsx';
import { StoreProducts } from './StoreProducts.jsx';
import { StoreSettingsForm } from './StoreSettingsForm.jsx';
import { getStorefront, setStorefrontStatus, storePath } from './storefrontApi.js';

function StoreStatus({ data, canManage, onChange }) {
  const { toast } = useToast();
  const [pending, setPending] = useState(false);
  const store = data.storefront;
  const published = store?.status === 'published';
  const url = store ? `${window.location.origin}${storePath(store.slug)}` : null;

  async function change(status) {
    setPending(true);
    try {
      onChange(await setStorefrontStatus(data.businessId, status));
      toast({ title: status === 'published' ? 'Store published' : 'Store unpublished' });
    } catch (error) {
      toast({ title: describeAuthError(error).message, tone: 'error' });
    }
    setPending(false);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      toast({ title: 'Store link copied' });
    } catch {
      toast({ title: 'Copy failed. Select the address and copy it yourself.', tone: 'error' });
    }
  }

  return (
    <Card className="mb-5 flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <h2 className="font-head text-[17px] leading-snug font-semibold">
            {published
              ? 'Your store is published'
              : store
                ? 'Your store is a draft'
                : 'Set up your store'}
          </h2>
          {store && (
            <Badge tone={published ? 'success' : 'neutral'} dot>
              {published ? 'Published' : 'Draft'}
            </Badge>
          )}
        </div>
        <p className="mt-1 text-[13px] text-muted">
          {store
            ? published
              ? `${data.catalog.visible} of ${data.catalog.active} active products are in the store.`
              : 'Customers cannot see it yet. Publish when your settings and products are ready.'
            : 'Choose an address and brand, then pick which products to show.'}
        </p>
        {url && (
          <div className="mt-2 flex min-w-0 items-center gap-1">
            <span className="truncate text-[13px] select-all">{url}</span>
            <Button variant="ghost" size="icon-sm" aria-label="Copy store link" onClick={copy}>
              <Copy aria-hidden="true" />
            </Button>
            {published && (
              <a
                href={storePath(store.slug)}
                target="_blank"
                rel="noopener"
                className="inline-flex shrink-0 items-center gap-1 rounded-ui px-2 py-1 text-[13px] font-medium text-primary hover:underline"
              >
                Open store
                <ExternalLink className="size-3.5" aria-hidden="true" />
                <span className="sr-only">(opens in a new tab)</span>
              </a>
            )}
          </div>
        )}
      </div>
      {canManage && store && (
        <Button
          variant={published ? 'secondary' : 'primary'}
          loading={pending}
          onClick={() => change(published ? 'draft' : 'published')}
        >
          {published ? 'Unpublish' : 'Publish store'}
        </Button>
      )}
    </Card>
  );
}

export default function StorefrontPage() {
  const { business, role } = useBusiness();
  const [tab, setTab] = useState('settings');
  const resource = useResource(`storefront:${business.id}`, (signal) =>
    getStorefront(business.id, signal),
  );
  const canManage = role === 'owner';
  const canPublish = role === 'owner' || role === 'manager';
  const data = resource.data && { ...resource.data, businessId: business.id };

  return (
    <>
      <PageHeader
        title="Storefront"
        desc="One website for all your Pages: address, brand, products, collections and the Facebook Pages that send shoppers here."
      />
      {resource.status === 'loading' && <PageSkeleton />}
      {resource.status === 'error' && (
        <Card>
          <ErrorState
            body="Store settings couldn't be loaded."
            action={<Button onClick={resource.reload}>Try again</Button>}
          />
        </Card>
      )}
      {resource.status === 'ready' && (
        <>
          <StoreStatus data={data} canManage={canManage} onChange={resource.setData} />
          <Tabs
            value={tab}
            onChange={setTab}
            label="Storefront sections"
            controls="storefront-panel"
            className="mb-5"
            options={[
              { value: 'settings', label: 'Store settings' },
              { value: 'editor', label: 'Store editor' },
              { value: 'products', label: 'Products', count: data.catalog.visible },
              { value: 'shared', label: 'Shared items' },
              { value: 'collections', label: 'Collections' },
              { value: 'pages', label: 'Pages' },
              { value: 'promotions', label: 'Promotions' },
              { value: 'content', label: 'Content' },
              { value: 'community', label: 'Reviews and Q&A' },
            ]}
          />
          <div id="storefront-panel" role="tabpanel">
            {tab === 'shared' && (
              <SharedItems
                businessId={business.id}
                currency={data.currency}
                canPublish={canPublish}
                canManage={canManage}
                onChanged={resource.reload}
              />
            )}
            {tab === 'collections' && (
              <CollectionsPanel
                businessId={business.id}
                currency={data.currency}
                canEdit={canPublish}
              />
            )}
            {tab === 'pages' && (
              <PagesPanel
                businessId={business.id}
                canManage={canManage}
                storeSlug={data.storefront?.slug ?? null}
              />
            )}
            {tab === 'promotions' && (
              <PromotionsPanel businessId={business.id} canManage={canManage} />
            )}
            {tab === 'content' && <ContentPanel businessId={business.id} canPublish={canManage} />}
            {tab === 'community' && (
              <CommunityPanel businessId={business.id} canModerate={canPublish} />
            )}
            {tab === 'editor' && (
              <StoreEditor
                businessId={business.id}
                role={role}
                storefront={data.storefront && { ...data.storefront, currency: data.currency }}
                onOpenSettings={() => setTab('settings')}
              />
            )}
            {tab === 'settings' ? (
              <StoreSettingsForm
                key={data.storefront ? 'saved' : 'new'}
                businessId={business.id}
                businessName={business.name}
                data={data}
                canManage={canManage}
                onSaved={resource.setData}
              />
            ) : tab === 'products' ? (
              <StoreProducts
                businessId={business.id}
                currency={data.currency}
                canPublish={canPublish}
                onChanged={resource.reload}
              />
            ) : null}
          </div>
        </>
      )}
    </>
  );
}
