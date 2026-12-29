import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { mockApi } from '../../../test/mockApi.js';
import { renderRoute } from '../../../test/renderRoute.jsx';
import { StoreFrame } from '../../store/StoreFrame.jsx';
import { ThemedHome } from '../../store/StoreHome.jsx';
import { historyReducer, initHistory, issuesBySection, ops, withFreshIds } from './editorModel.js';

// Commerce 2.2 E01B: the store editor model, the themed public renderer and the editor's
// draft workflow against a mocked API (the server rules are covered by storeEditor.test.js).

const PRESET = {
  light: {
    paper: '#fffdf8',
    surface: '#fffdf8',
    soft: '#f3ebdc',
    ink: '#262019',
    muted: '#6f6455',
    line: '#e4d8c4',
    accent: '#b4471f',
  },
  dark: {
    paper: '#171310',
    surface: '#26201a',
    soft: '#2a231c',
    ink: '#f5efe4',
    muted: '#c4b8a6',
    line: '#3d342a',
    accent: '#b4471f',
  },
  headingFont: 'fraunces',
  bodyFont: 'inter',
  mode: 'light',
  spacing: 'comfortable',
  buttonShape: 'soft',
  photoCrop: 'portrait',
  density: 'comfortable',
};

function documentFixture() {
  return {
    schemaVersion: 1,
    preset: 'novara',
    locales: { default: 'en', enabled: ['en'] },
    brand: { name: null, tagline: {}, logoMediaId: null, faviconMediaId: null },
    theme: { light: {}, dark: {} },
    header: { announcement: { enabled: false, text: {}, target: null }, links: [] },
    footer: { links: [], note: {} },
    product: { showSku: true, showBrand: true, showDelivery: true, showVariants: true },
    checkout: { note: {} },
    chat: { placement: 'right' },
    content: {
      contact: { email: null, phone: null, address: null },
      policies: { shipping: {}, returns: {}, privacy: {} },
    },
    sections: [
      {
        id: 'herodefault',
        type: 'hero',
        hidden: false,
        slides: [{ id: 'slidedefault', title: {}, body: {}, cta: null, image: null }],
      },
      {
        id: 'newestdefault',
        type: 'productCollection',
        hidden: false,
        title: { en: 'New in' },
        source: { type: 'latest' },
        limit: 8,
      },
      {
        id: 'deliverydefault',
        type: 'delivery',
        hidden: false,
        title: { en: 'Delivery' },
      },
    ],
  };
}

const TEMPLATES = {
  promo: {
    type: 'promo',
    hidden: false,
    title: { en: 'Add a headline' },
    body: {},
    cta: null,
    image: null,
    tone: 'soft',
  },
};

function editorState(overrides = {}) {
  const document = documentFixture();
  return {
    store: { slug: 'noksha', status: 'published' },
    labels: {},
    draft: {
      id: '11',
      number: 3,
      kind: 'save',
      sourceNumber: null,
      createdAt: '2026-12-24T10:00:00.000Z',
      createdBy: 'Rafiq Islam',
    },
    published: {
      id: '10',
      number: 2,
      kind: 'save',
      sourceNumber: null,
      createdAt: '2026-12-24T09:00:00.000Z',
      createdBy: 'Rafiq Islam',
      publishedAt: '2026-12-24T09:05:00.000Z',
    },
    document,
    defaults: { document: documentFixture(), sections: { ...TEMPLATES } },
    options: {
      locales: ['en', 'bn'],
      fonts: ['newsreader', 'inter', 'hind-siliguri'],
      modes: ['light', 'dark', 'system'],
      spacing: ['compact', 'comfortable', 'airy'],
      buttonShapes: ['square', 'soft', 'pill'],
      photoCrops: ['portrait', 'square', 'landscape'],
      densities: ['compact', 'comfortable', 'spacious'],
      focusPoints: ['center', 'top', 'bottom', 'left', 'right'],
      benefitIcons: ['truck', 'shield'],
      sectionTypes: ['promo'],
      plannedSections: [
        { type: 'reviews', phase: 'E02B', reason: 'Needs verified-purchase reviews.' },
      ],
      maxBytes: 65536,
    },
    preset: PRESET,
    catalog: {
      collections: [],
      pages: [{ id: '4', name: 'Noksha', ref: 'noksha', effective: true }],
      brands: ['Noksha'],
      categories: ['Shirt'],
    },
    ...overrides,
  };
}

const storefront = {
  storefront: {
    slug: 'noksha',
    status: 'published',
    displayName: 'Noksha',
    deliveryOptions: [{ id: '1', label: 'Inside Dhaka', fee: '80.00', eta: null }],
    codEnabled: true,
  },
  suggestion: { slug: 'noksha', displayName: 'Noksha' },
  currency: 'BDT',
  catalog: { active: 2, visible: 2 },
};

const previewStore = { store: { slug: 'noksha', name: 'Noksha', theme: null } };

function routes(businessId, extra = {}) {
  return {
    [`GET /businesses/${businessId}/storefront`]: () => [200, storefront],
    [`GET /businesses/${businessId}/storefront/editor`]: () => [200, editorState()],
    [`POST /businesses/${businessId}/storefront/editor/preview`]: () => [200, previewStore],
    ...extra,
  };
}

async function openEditor(businessId) {
  const user = userEvent.setup();
  renderRoute(`/app/${businessId}/storefront`);
  await user.click(await screen.findByRole('tab', { name: 'Store editor' }));
  await screen.findByRole('navigation', { name: 'Store outline' });
  return user;
}

const outlineTitles = () =>
  within(screen.getByRole('navigation', { name: 'Store outline' }))
    .getAllByRole('listitem')
    .map((li) => li.getAttribute('data-testid'))
    .filter(Boolean);

describe('Commerce 2.2 E01B editor model', () => {
  it('coalesces typing into one undo step and supports redo', () => {
    let state = initHistory({ n: 0 });
    state = historyReducer(state, { type: 'edit', document: { n: 1 }, key: 'title', now: 1000 });
    state = historyReducer(state, { type: 'edit', document: { n: 2 }, key: 'title', now: 1300 });
    state = historyReducer(state, { type: 'edit', document: { n: 3 }, key: 'other', now: 1400 });
    expect(state.past).toEqual([{ n: 0 }, { n: 2 }]);
    state = historyReducer(state, { type: 'undo' });
    expect(state.present).toEqual({ n: 2 });
    state = historyReducer(state, { type: 'undo' });
    expect(state.present).toEqual({ n: 0 });
    state = historyReducer(state, { type: 'redo' });
    expect(state.present).toEqual({ n: 2 });
    state = historyReducer(state, { type: 'edit', document: { n: 9 } });
    expect(state.future).toEqual([]);
  });

  it('duplicates with fresh stable IDs but keeps catalog references', () => {
    const doc = documentFixture();
    doc.sections.push({
      id: 'pickedone',
      type: 'productCollection',
      hidden: false,
      title: {},
      source: { type: 'products', items: [{ kind: 'product', id: '42' }] },
      limit: 8,
    });
    const { doc: next, id } = ops.duplicateSection(doc, 'pickedone');
    const copy = next.sections.find((s) => s.id === id);
    expect(id).toMatch(/^[a-z][a-z0-9]{9}$/);
    expect(id).not.toBe('pickedone');
    expect(copy.source.items).toEqual([{ kind: 'product', id: '42' }]);
    expect(next.sections.map((s) => s.id).indexOf(id)).toBe(4);

    const hero = withFreshIds(doc.sections[0]);
    expect(hero.slides[0].id).not.toBe('slidedefault');
    expect(ops.moveSection(doc, 'deliverydefault', 0).sections[0].id).toBe('deliverydefault');
    expect(ops.toggleHidden(doc, 'herodefault').sections[0].hidden).toBe(true);
    expect(ops.removeSection(doc, 'herodefault').sections).toHaveLength(3);
  });

  it('maps server issues to the sections they belong to', () => {
    const doc = documentFixture();
    const map = issuesBySection(
      [
        { path: 'document.sections.1.title.en', message: 'Too long' },
        { path: 'document.theme.light.paper', message: 'Low contrast' },
      ],
      doc.sections,
    );
    expect(map.get('newestdefault')).toHaveLength(1);
    expect(map.get('global')[0].message).toBe('Low contrast');
  });
});

function themedStore(theme) {
  return {
    slug: 'noksha',
    name: 'Noksha',
    tagline: null,
    heroTitle: 'Noksha',
    heroBody: null,
    accentColor: '#b4471f',
    accentText: '#ffffff',
    look: 'themed',
    logo: null,
    hero: null,
    contact: { email: null, phone: null, address: null },
    policies: { shipping: 'Two days', returns: null, privacy: null },
    delivery: { options: [], freeDeliveryMin: null },
    currency: 'BDT',
    aiChatEnabled: false,
    payment: { cod: { enabled: true, note: null }, online: { enabled: false } },
    categories: ['Shirt'],
    collections: [],
    pages: [],
    theme,
  };
}

function themeFixture(overrides = {}) {
  return {
    revision: 4,
    locales: { default: 'en', enabled: ['en', 'bn'] },
    brand: { name: null, tagline: {}, logo: null, favicon: null },
    tokens: {
      ...PRESET,
      light: { ...PRESET.light, accentText: '#ffffff' },
      dark: { ...PRESET.dark, accentText: '#ffffff' },
      mode: 'system',
      buttonShape: 'pill',
    },
    header: {
      announcement: {
        text: { en: 'Free delivery this week', bn: 'এই সপ্তাহে ফ্রি ডেলিভারি' },
        link: null,
      },
      links: [
        {
          id: 'navlinkone',
          label: { en: 'Journal' },
          link: { href: 'https://example.com/journal' },
          children: [],
        },
      ],
    },
    footer: { links: [], note: {} },
    product: { showSku: true, showBrand: true, showDelivery: true, showVariants: true },
    checkout: { note: {} },
    chat: { placement: 'left' },
    content: { contact: {}, policies: { shipping: {}, returns: {}, privacy: {} } },
    sections: [
      {
        id: 'promoone',
        type: 'promo',
        title: { en: 'Eid edit', bn: 'ঈদ সংগ্রহ' },
        body: {},
        cta: { label: { en: 'Shop shirts' }, link: { to: '/products?category=Shirt' } },
        image: null,
        tone: 'accent',
      },
      {
        id: 'emptyone',
        type: 'productCollection',
        title: { en: 'Picked' },
        items: [],
        viewAll: null,
      },
    ],
    ...overrides,
  };
}

function renderThemed(store, { locale = 'en', preview = false } = {}) {
  return render(
    <MemoryRouter>
      <StoreFrame store={store} slug="noksha" locale={locale} preview={preview}>
        <ThemedHome />
      </StoreFrame>
    </MemoryRouter>,
  );
}

describe('Commerce 2.2 E01B themed storefront', () => {
  it('applies validated tokens, translated copy and safe outside links', () => {
    mockApi({});
    const { container } = renderThemed(themedStore(themeFixture()), { locale: 'bn' });
    const root = container.querySelector('.store');
    expect(root).toHaveAttribute('data-look', 'themed');
    expect(root).toHaveAttribute('data-mode', 'system');
    expect(root).toHaveAttribute('data-shape', 'pill');
    expect(root).toHaveAttribute('data-chat', 'left');
    expect(root).toHaveAttribute('lang', 'bn');
    expect(root.style.getPropertyValue('--t-light-accent')).toBe('#b4471f');
    expect(root.style.getPropertyValue('--t-dark-paper')).toBe('#171310');
    expect(screen.getByText('এই সপ্তাহে ফ্রি ডেলিভারি')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'ঈদ সংগ্রহ' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Shop shirts' })).toHaveAttribute(
      'href',
      '/store/noksha/products?category=Shirt',
    );
    const outside = screen.getAllByRole('link', { name: /Journal/ })[0];
    expect(outside).toHaveAttribute('rel', 'noopener noreferrer');
    expect(outside).toHaveAttribute('target', '_blank');
    // Customers never see an empty product block; only one h1 exists (the store name).
    expect(screen.queryByText('Picked')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'English' })).toBeInTheDocument();
  });

  it('explains empty blocks in the preview and keeps links from navigating', async () => {
    mockApi({});
    renderThemed(themedStore(themeFixture()), { preview: true });
    expect(screen.getByText(/No products match this block right now/)).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Shop shirts' });
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });
});

describe('Commerce 2.2 E01B editor workflow', () => {
  it('reorders by keyboard, hides, adds and undoes, then saves against the current draft', async () => {
    const saves = [];
    mockApi({
      routes: routes('101', {
        'PUT /businesses/101/storefront/editor/draft': ({ body }) => {
          saves.push(body);
          return [
            200,
            {
              draft: {
                id: '12',
                number: 4,
                kind: 'save',
                sourceNumber: null,
                createdAt: '2026-12-24T11:00:00.000Z',
                createdBy: 'Rafiq Islam',
              },
              published: editorState().published,
              document: body.document,
            },
          ];
        },
      }),
    });
    const user = await openEditor('101');
    expect(outlineTitles()).toEqual([
      'outline-herodefault',
      'outline-newestdefault',
      'outline-deliverydefault',
    ]);

    // Alt+ArrowDown moves the focused section and keeps focus on it.
    const newest = document.querySelector('[data-section-row="newestdefault"]');
    newest.focus();
    await user.keyboard('{Alt>}{ArrowDown}{/Alt}');
    expect(outlineTitles()).toEqual([
      'outline-herodefault',
      'outline-deliverydefault',
      'outline-newestdefault',
    ]);
    expect(await screen.findByText(/New in moved to position 3 of 3/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Hide Delivery' }));
    expect(screen.getByRole('button', { name: 'Show Delivery' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await user.click(screen.getByRole('button', { name: 'Add a section' }));
    await user.click(screen.getByRole('menuitem', { name: /Promo banner/ }));
    expect(outlineTitles()).toHaveLength(4);
    // Planned blocks are listed as coming later, not addable.
    await user.click(screen.getByRole('button', { name: 'Add a section' }));
    expect(screen.getByText(/Needs verified-purchase reviews/)).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /review/i })).not.toBeInTheDocument();
    await user.keyboard('{Escape}');

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(outlineTitles()).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: 'Redo' }));
    expect(outlineTitles()).toHaveLength(4);

    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(saves).toHaveLength(1));
    expect(saves[0].baseRevisionId).toBe('11');
    expect(saves[0].document.sections.map((s) => s.type)).toEqual([
      'hero',
      'promo', // added after the selected section (the hero)
      'delivery',
      'productCollection',
    ]);
    expect(saves[0].document.sections[2].hidden).toBe(true);
    expect(await screen.findByText(/Draft saved as version 4/)).toBeInTheDocument();
  });

  it('shows a stale-draft notice instead of overwriting another editor', async () => {
    mockApi({
      routes: routes('101', {
        'PUT /businesses/101/storefront/editor/draft': () => [
          409,
          {
            error: {
              code: 'STALE_DRAFT',
              message: 'Someone saved a newer draft.',
              requestId: 'r',
              details: { current: { id: '13', number: 5, createdBy: 'Mina' } },
            },
          },
        ],
      }),
    });
    const user = await openEditor('101');
    await user.click(screen.getByRole('button', { name: 'Hide Delivery' }));
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    const dialog = await screen.findByRole('dialog', { name: 'Someone saved a newer draft' });
    expect(within(dialog).getByText(/Version 5 by Mina/)).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: 'Load the latest draft' }),
    ).toBeInTheDocument();
  });

  it('lets managers edit but not publish, and marks problems from the server', async () => {
    mockApi({
      routes: routes('102', {
        'POST /businesses/102/storefront/editor/preview': () => [
          400,
          {
            error: {
              code: 'VALIDATION_FAILED',
              message: 'Some fields are invalid.',
              requestId: 'r',
              details: {
                issues: [
                  {
                    location: 'body',
                    path: 'document.sections.1.title.en',
                    message:
                      'Use plain text only; formatting characters such as < and > are not allowed.',
                  },
                ],
              },
            },
          },
        ],
      }),
    });
    await openEditor('102');
    expect(screen.getByText('Only owners can publish.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Publish/ })).not.toBeInTheDocument();
    expect(await screen.findByText('1 problem to fix before saving')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '1 problem' })).toBeInTheDocument();
  });
});
