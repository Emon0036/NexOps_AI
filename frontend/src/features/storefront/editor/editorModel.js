/**
 * Commerce 2.2 E01B store editor model: pure functions over the theme document, plus an
 * undo/redo history. The server re-validates everything; this only keeps edits tidy.
 */

export const SECTION_LABELS = {
  hero: 'Hero slides',
  categoryTiles: 'Category tiles',
  productCollection: 'Product collection',
  promo: 'Promo banner',
  benefits: 'Benefits',
  gallery: 'Gallery',
  delivery: 'Delivery',
  contact: 'Contact',
  policies: 'Policies',
  sale: 'Sale',
  reviews: 'Verified reviews',
  newsletter: 'Newsletter sign-up',
};

export const SECTION_HINTS = {
  hero: 'Large headline with up to five slides',
  categoryTiles: 'Shortcuts to categories or collections',
  productCollection: 'Items from a collection, brand, Page or your picks',
  promo: 'Headline, text, button and photo',
  benefits: 'Short reasons to buy, with icons',
  gallery: 'Up to twelve photos',
  delivery: 'Your delivery methods and fees',
  contact: 'Phone, email and address',
  policies: 'Links to shipping, returns and privacy',
  sale: 'Your running automatic promotions',
  reviews: 'Published reviews from delivered orders',
  newsletter: 'Email sign-up with confirmation',
};

export const GLOBAL_PANELS = [
  { key: 'brand', label: 'Brand and colours' },
  { key: 'languages', label: 'Languages' },
  { key: 'header', label: 'Header and navigation' },
  { key: 'footer', label: 'Footer' },
  { key: 'product', label: 'Product page' },
  { key: 'checkout', label: 'Checkout and chat' },
  { key: 'content', label: 'Contact and policies' },
];

const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

/** A fresh stable ID: a letter, then 9 letters or digits (matches the server's pattern). */
export function newId(random = Math.random) {
  let id = ID_ALPHABET[Math.floor(random() * 26)];
  for (let i = 0; i < 9; i += 1) id += ID_ALPHABET[Math.floor(random() * ID_ALPHABET.length)];
  return id;
}

/** Deep copy that gives every object carrying a stable `id` (not catalog refs) a new one. */
export function withFreshIds(value) {
  if (Array.isArray(value)) return value.map(withFreshIds);
  if (value && typeof value === 'object') {
    const copy = {};
    for (const [key, child] of Object.entries(value)) copy[key] = withFreshIds(child);
    if (typeof value.id === 'string' && (value.id === '' || /^[a-z]/.test(value.id))) {
      copy.id = newId();
    }
    return copy;
  }
  return value;
}

export function sectionTitle(section, locale = 'en') {
  const title = section.title?.[locale] || section.title?.en || section.title?.bn;
  if (section.type === 'hero') {
    const first = section.slides?.[0]?.title;
    return first?.[locale] || first?.en || first?.bn || 'Store headline';
  }
  return title || SECTION_LABELS[section.type] || section.type;
}

const move = (list, from, to) => {
  if (to < 0 || to >= list.length || from === to) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
};

export const ops = {
  moveSection(doc, id, toIndex) {
    const from = doc.sections.findIndex((s) => s.id === id);
    if (from < 0) return doc;
    return { ...doc, sections: move(doc.sections, from, toIndex) };
  },
  addSection(doc, template, atIndex = doc.sections.length) {
    const section = withFreshIds({ ...template, id: '' });
    const sections = [...doc.sections];
    sections.splice(atIndex, 0, section);
    return { doc: { ...doc, sections }, id: section.id };
  },
  duplicateSection(doc, id) {
    const index = doc.sections.findIndex((s) => s.id === id);
    if (index < 0) return { doc, id: null };
    const copy = withFreshIds(doc.sections[index]);
    const sections = [...doc.sections];
    sections.splice(index + 1, 0, copy);
    return { doc: { ...doc, sections }, id: copy.id };
  },
  removeSection(doc, id) {
    return { ...doc, sections: doc.sections.filter((s) => s.id !== id) };
  },
  toggleHidden(doc, id) {
    return {
      ...doc,
      sections: doc.sections.map((s) => (s.id === id ? { ...s, hidden: !s.hidden } : s)),
    };
  },
  replaceSection(doc, id, section) {
    return { ...doc, sections: doc.sections.map((s) => (s.id === id ? section : s)) };
  },
};

/** Moves one item of an array (for slides, tiles, links and picked products). */
export const moveItem = move;

// ---------------------------------------------------------------------------------------------
// History: typing in one field within a short window counts as one step.

const LIMIT = 100;
const COALESCE_MS = 900;

export function initHistory(document) {
  return { past: [], present: document, future: [], lastKey: null, lastAt: 0 };
}

export function historyReducer(state, action) {
  switch (action.type) {
    case 'edit': {
      const now = action.now ?? Date.now();
      const coalesce =
        action.key && action.key === state.lastKey && now - state.lastAt < COALESCE_MS;
      return {
        past: coalesce ? state.past : [...state.past, state.present].slice(-LIMIT),
        present: action.document,
        future: [],
        lastKey: action.key ?? null,
        lastAt: now,
      };
    }
    case 'undo': {
      if (!state.past.length) return state;
      const previous = state.past.at(-1);
      return {
        past: state.past.slice(0, -1),
        present: previous,
        future: [state.present, ...state.future],
        lastKey: null,
        lastAt: 0,
      };
    }
    case 'redo': {
      if (!state.future.length) return state;
      const [next, ...rest] = state.future;
      return {
        past: [...state.past, state.present],
        present: next,
        future: rest,
        lastKey: null,
        lastAt: 0,
      };
    }
    case 'load':
      return initHistory(action.document);
    default:
      return state;
  }
}

/** Groups server issues (paths like `document.sections.2.title.en`) for the outline. */
export function issuesBySection(issues, sections) {
  const map = new Map();
  for (const issue of issues) {
    const match = /^document\.sections\.(\d+)/.exec(issue.path ?? '');
    const section = match ? sections[Number(match[1])] : null;
    const key = section ? section.id : 'global';
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(issue);
  }
  return map;
}

/** Field error lookup for a form rooted at `base` (an array path inside the document). */
export function errorLookup(issues, base) {
  const prefix = ['document', ...base].join('.');
  return (path = []) => {
    const full = [prefix, ...path].join('.');
    const hit = issues.find((i) => i.path === full || i.path?.startsWith(`${full}.`));
    return hit?.message;
  };
}
