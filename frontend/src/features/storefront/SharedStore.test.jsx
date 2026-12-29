import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi } from '../../test/mockApi.js';
import { renderRoute } from '../../test/renderRoute.jsx';

// Commerce 2.2 admin: Connect Pages, shared items from another owned business, collections and
// bulk assignment. Every change goes through a preview first.

const storefront = {
  storefront: null,
  suggestion: { slug: 'noksha', displayName: 'Noksha' },
  currency: 'BDT',
  catalog: { active: 1, visible: 0 },
};
const collections = {
  collections: [
    {
      id: '5',
      slug: 'clothing',
      name: 'Clothing',
      description: null,
      visible: true,
      position: 0,
      itemCount: 0,
    },
  ],
};
const noLinks = {
  links: [],
  eligible: [],
  collections: [{ id: '5', name: 'Clothing' }],
  rightsTtlDays: 30,
};
const product = {
  id: '7',
  name: 'Black Shirt M',
  sku: 'NK-SH-M',
  category: 'Shirt',
  brand: 'Noksha',
  variant: { familyId: '3', options: { Size: 'M', Color: 'Black' } },
  collectionIds: [],
  pageLinkIds: [],
  price: '1000.00',
  stockQty: 10,
  status: 'active',
  slug: null,
  visible: false,
  publishedAt: null,
  images: [],
};

function base(id, extra = {}) {
  return {
    [`GET /businesses/${id}/storefront`]: () => [200, storefront],
    [`GET /businesses/${id}/storefront/collections`]: () => [200, collections],
    [`GET /businesses/${id}/storefront/families`]: () => [200, { families: [] }],
    [`GET /businesses/${id}/storefront/pages`]: () => [200, noLinks],
    ...extra,
  };
}

describe('Commerce 2.2 storefront admin', () => {
  it('lets the owner widen a Page’s AI to the whole store', async () => {
    const user = userEvent.setup();
    const saved = [];
    const link = {
      id: '3',
      ref: 'elora',
      pageName: 'Elora',
      channelId: '9',
      business: { id: '102', name: 'Elora Perfumes' },
      sameBusiness: false,
      status: 'active',
      state: 'active',
      defaultCollection: null,
      aiWholeStore: false,
      rightsExpiresAt: '2027-01-20T10:00:00.000Z',
    };
    mockApi({
      routes: base('101', {
        'GET /businesses/101/storefront/pages': () => [
          200,
          { links: [{ ...link, ...saved.at(-1) }], eligible: [], collections: [] },
        ],
        'PATCH /businesses/101/storefront/pages/3': ({ body }) => {
          saved.push(body);
          return [200, { link: { ...link, ...body } }];
        },
      }),
    });
    renderRoute('/app/101/storefront');
    await user.click(await screen.findByRole('tab', { name: 'Pages' }));
    const toggle = await screen.findByRole('switch', {
      name: 'Recommend the whole store on Elora',
    });
    expect(toggle).not.toBeChecked();
    expect(screen.getByText(/they use the products of Elora Perfumes/)).toBeInTheDocument();
    await user.click(toggle);
    expect(saved).toEqual([{ aiWholeStore: true }]);
    expect(
      await screen.findByRole('switch', {
        name: 'Recommend the whole store on Elora',
        checked: true,
      }),
    ).toBeInTheDocument();
    expect(screen.getByText(/can recommend everything published in the store/)).toBeInTheDocument();
    expect(screen.queryByText(/use only the items promoted on it/)).not.toBeInTheDocument();
  });

  it('checks a Page before connecting it', async () => {
    const posts = [];
    mockApi({
      routes: base('101', {
        'GET /businesses/101/storefront/pages': () => [
          200,
          {
            ...noLinks,
            eligible: [
              {
                channelId: '9',
                pageName: 'Elora',
                business: { id: '12', name: 'Elora' },
                linkedElsewhere: false,
              },
              {
                channelId: '8',
                pageName: 'Old Page',
                business: { id: '13', name: 'Other' },
                linkedElsewhere: true,
              },
            ],
          },
        ],
        'POST /businesses/101/storefront/pages': ({ body }) => {
          posts.push(body);
          if (body.preview) {
            return [
              200,
              {
                preview: {
                  ok: true,
                  page: { name: 'Elora', business: 'Elora' },
                  checks: [
                    {
                      key: 'page_owner',
                      ok: true,
                      label: 'You are an active owner of the business that connected this Page',
                    },
                    {
                      key: 'page_rights',
                      ok: true,
                      label: 'Meta confirms the saved Page connection still works',
                    },
                  ],
                },
              },
            ];
          }
          return [200, { link: { id: '1', pageName: 'Elora' } }];
        },
      }),
    });
    const user = userEvent.setup();
    renderRoute('/app/101/storefront');
    await user.click(await screen.findByRole('tab', { name: 'Pages' }));

    expect(await screen.findByText('No Pages promote this store yet')).toBeInTheDocument();
    const connect = screen.getByRole('button', { name: 'Connect Page' });
    expect(connect).toBeDisabled();
    expect(screen.getByRole('option', { name: /Old Page.*promotes another store/ })).toBeDisabled();

    await user.selectOptions(screen.getByLabelText('Page'), '9');
    await user.selectOptions(screen.getAllByLabelText(/Opens on/)[0], '5');
    await user.click(screen.getByRole('button', { name: 'Check Page' }));
    expect(
      await screen.findByText('Meta confirms the saved Page connection still works'),
    ).toBeInTheDocument();
    await user.click(connect);
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(posts).toEqual([
      { channelId: '9', defaultCollectionId: '5', preview: true },
      { channelId: '9', defaultCollectionId: '5', preview: false },
    ]);
  });

  it('previews then adds items from another owned business', async () => {
    const grants = [];
    mockApi({
      routes: base('101', {
        'GET /businesses/101/storefront/listings': () => [
          200,
          { items: [], total: 0, page: 1, pageSize: 20 },
        ],
        'GET /businesses/101/storefront/sources': () => [
          200,
          { sources: [{ id: '12', name: 'Elora', activeProducts: 2 }] },
        ],
        'GET /businesses/101/storefront/sources/12/products': () => [
          200,
          {
            items: [
              {
                id: '21',
                sku: 'EL-OUD-50',
                name: 'Midnight Oud 50 ml',
                category: 'Perfume',
                brand: null,
                price: '1500.00',
                stockQty: 5,
                status: 'active',
                options: null,
                listing: null,
              },
              {
                id: '22',
                sku: 'EL-GIFT',
                name: 'Gift Box',
                category: 'Gift Set',
                brand: null,
                price: '900.00',
                stockQty: 4,
                status: 'active',
                options: null,
                listing: { id: '4', status: 'active' },
              },
            ],
            total: 2,
            page: 1,
            pageSize: 25,
          },
        ],
        'POST /businesses/101/storefront/listings': ({ body }) => {
          grants.push(body);
          return body.preview
            ? [
                200,
                {
                  preview: {
                    grantable: [{ productId: '21', sku: 'EL-OUD-50', name: 'Midnight Oud 50 ml' }],
                    blocked: [],
                  },
                },
              ]
            : [200, { granted: [{ productId: '21' }], blocked: [] }];
        },
      }),
    });
    const user = userEvent.setup();
    renderRoute('/app/101/storefront');
    await user.click(await screen.findByRole('tab', { name: 'Shared items' }));
    expect(await screen.findByText('No shared items yet')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Add items' }));
    const dialog = await screen.findByRole('dialog');
    await user.selectOptions(within(dialog).getByLabelText('From business'), '12');
    const gift = await within(dialog).findByRole('checkbox', { name: /Gift Box/ });
    expect(gift).toBeDisabled();
    await user.click(within(dialog).getByRole('checkbox', { name: /Midnight Oud/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Check 1 item' }));
    expect(
      await within(dialog).findByText(/1 item will be added as hidden items/),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Add 1 item' }));
    await waitFor(() => expect(grants).toHaveLength(2));
    expect(grants[1]).toEqual({ sourceBusinessId: '12', productIds: ['21'], preview: false });
  });

  it('bulk-assigns selected products to a collection after a preview', async () => {
    const bulk = [];
    mockApi({
      routes: base('101', {
        'GET /businesses/101/storefront/products': () => [
          200,
          { items: [product], total: 1, page: 1, pageSize: 20 },
        ],
        'POST /businesses/101/storefront/bulk': ({ body }) => {
          bulk.push(body);
          return [
            200,
            {
              preview: body.preview,
              results: [{ productId: '7', name: 'Black Shirt M', ok: true }],
            },
          ];
        },
      }),
    });
    const user = userEvent.setup();
    renderRoute('/app/101/storefront');
    await user.click(await screen.findByRole('tab', { name: /Products/ }));
    expect(await screen.findByText('Noksha, M / Black')).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'Select Black Shirt M' }));
    await user.click(screen.getByRole('button', { name: 'Add to collection or Page' }));
    const dialog = await screen.findByRole('dialog');
    const check = within(dialog).getByRole('button', { name: 'Check items' });
    expect(check).toBeDisabled();
    await user.click(within(dialog).getByRole('checkbox', { name: 'Clothing' }));
    await user.click(check);
    expect(await within(dialog).findByText('1 item will change.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Add 1 item' }));
    await waitFor(() => expect(bulk).toHaveLength(2));
    expect(bulk[1]).toEqual({
      action: 'assign',
      items: [{ productId: '7' }],
      preview: false,
      collectionIds: ['5'],
      pageLinkIds: [],
    });
  });

  it('shows managers Pages and shared items without owner actions', async () => {
    mockApi({
      routes: base('102', {
        'GET /businesses/102/storefront/listings': () => [
          200,
          { items: [], total: 0, page: 1, pageSize: 20 },
        ],
      }),
    });
    const user = userEvent.setup();
    renderRoute('/app/102/storefront');
    await user.click(await screen.findByRole('tab', { name: 'Pages' }));
    expect(await screen.findByText(/An owner can connect Facebook Pages/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Check Page' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Shared items' }));
    expect(await screen.findByText(/An owner can add products/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add items' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Collections' }));
    expect(await screen.findByText('Clothing')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create collection' })).toBeInTheDocument();
  });
});
