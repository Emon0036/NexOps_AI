/** Colour contrast (WCAG 2.x relative luminance), so tenant colours stay readable. */

function luminance(hex) {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Text colour for content placed on the accent (buttons): whichever contrasts more. */
export function accentTextColor(accent) {
  return contrastRatio(accent, '#ffffff') >= contrastRatio(accent, '#111111')
    ? '#ffffff'
    : '#111111';
}
