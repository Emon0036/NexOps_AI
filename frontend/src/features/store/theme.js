/**
 * Commerce 2.2 E01B: turn a published (or previewed) theme into attributes for the store root.
 * Every value is a server-validated hex colour or enum token; nothing here accepts CSS text.
 * A store without a published theme gets the NOVARA design with the accent from its settings.
 */

export const FONT_STACKS = {
  newsreader: "'Store Taka', 'Newsreader Variable', 'Hind Siliguri', Georgia, serif",
  inter: "'Store Taka', 'Inter Variable', 'Hind Siliguri', ui-sans-serif, system-ui, sans-serif",
  'hind-siliguri': "'Hind Siliguri', 'Inter Variable', ui-sans-serif, system-ui, sans-serif",
  fraunces: "'Store Taka', 'Fraunces Variable', 'Hind Siliguri', Georgia, serif",
  'plus-jakarta-sans':
    "'Store Taka', 'Plus Jakarta Sans Variable', 'Hind Siliguri', ui-sans-serif, system-ui, sans-serif",
  caveat: "'Store Taka', 'Caveat', 'Hind Siliguri', cursive",
};

/** The NOVARA accent, and the settings form's old starting colour, which meant "not chosen". */
export const NOVARA_ACCENT = '#b4471f';
const OLD_DEFAULT_ACCENT = '#2b4c7e';

const PALETTE_KEYS = ['paper', 'surface', 'soft', 'ink', 'muted', 'line', 'accent'];
const NOVARA = {
  light: { paper: '#faf5ec', surface: '#fffdf8', soft: '#f3ebdc', ink: '#262019' },
  dark: { paper: '#171310', surface: '#26201a', soft: '#201913', ink: '#f5efe4' },
};

const rgb = (hex) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
const luminance = (hex) => {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const mix = (a, b, share) => {
  const from = rgb(a);
  const to = rgb(b);
  return `#${from
    .map((v, i) =>
      Math.round(v + (to[i] - v) * share)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
};

/**
 * Tints made from an owner's own colours: the soft chip behind accent text, and the accent moved
 * towards the ink until it reads as text (4.5:1) on every background it is used on. The NOVARA
 * palette keeps the reference page's exact values, which are the stylesheet's fallbacks.
 */
function tints(mode, palette) {
  const base = NOVARA[mode];
  const own = Object.keys(base).some((key) => palette[key].toLowerCase() !== base[key]);
  if (!own && palette.accent.toLowerCase() === NOVARA_ACCENT) return {};
  const chip = mix(palette.surface, palette.accent, mode === 'dark' ? 0.2 : 0.12);
  const grounds = [palette.paper, palette.surface, palette.soft, chip];
  let ink = palette.accent;
  for (let share = 0; share <= 1; share += 0.1) {
    ink = mix(palette.accent, palette.ink, share);
    if (grounds.every((ground) => contrast(ink, ground) >= 4.5)) break;
  }
  return { [`--t-${mode}-chip`]: chip, [`--t-${mode}-accent-ink`]: ink };
}

/** Attributes for the .store element: data-* tokens plus --t-* custom properties. */
export function themeAttributes(store) {
  const theme = store.theme;
  if (!theme) {
    const chosen = store.accentColor?.toLowerCase() !== OLD_DEFAULT_ACCENT && store.accentColor;
    const accent = chosen || NOVARA_ACCENT;
    const accentText = chosen ? store.accentText : '#ffffff';
    const style = {};
    for (const mode of ['light', 'dark']) {
      style[`--t-${mode}-accent`] = accent;
      style[`--t-${mode}-accent-text`] = accentText;
      Object.assign(style, tints(mode, { ...NOVARA[mode], accent }));
    }
    return {
      'data-look': store.look,
      'data-mode': 'light',
      'data-crop': 'landscape',
      'data-chat': 'right',
      style,
    };
  }
  const { tokens } = theme;
  const head = FONT_STACKS[tokens.headingFont] ?? FONT_STACKS.fraunces;
  const style = {
    '--t-head': head,
    // Unset for Fraunces: its accented words use the small italic file (fonts/fonts.css).
    ...(head === FONT_STACKS.fraunces ? {} : { '--t-head-em': head }),
    '--t-body': FONT_STACKS[tokens.bodyFont] ?? FONT_STACKS['plus-jakarta-sans'],
  };
  for (const mode of ['light', 'dark']) {
    for (const key of PALETTE_KEYS) style[`--t-${mode}-${key}`] = tokens[mode][key];
    style[`--t-${mode}-accent-text`] = tokens[mode].accentText;
    Object.assign(style, tints(mode, tokens[mode]));
  }
  return {
    'data-look': 'themed',
    'data-mode': tokens.mode,
    'data-shape': tokens.buttonShape,
    'data-spacing': tokens.spacing,
    'data-density': tokens.density,
    'data-crop': tokens.photoCrop,
    'data-chat': theme.chat?.placement ?? 'right',
    style,
  };
}

/** The visitor's language: ?lang= when the store offers it, else the store default. */
export function resolveLocale(theme, requested) {
  if (!theme) return 'en';
  const { enabled, default: fallback } = theme.locales;
  return enabled.includes(requested) ? requested : fallback;
}

/** Text from translated copy in the given language, falling back to any filled-in language. */
export function pickText(copy, locale) {
  if (!copy) return '';
  return copy[locale] || copy.en || copy.bn || '';
}

export const FOCUS_CLASS = {
  center: 'object-center',
  top: 'object-top',
  bottom: 'object-bottom',
  left: 'object-left',
  right: 'object-right',
};

/** App path for a resolved theme link ({ to } inside the store, { href } outside). */
export function linkProps(link, slug) {
  if (!link) return null;
  if (link.href) return { href: link.href, external: true };
  return { to: `/store/${slug}${link.to}` };
}

/** postMessage tag shared by the store editor and its preview frame (same origin only). */
export const PREVIEW_SOURCE = 'nexops-store-editor';
