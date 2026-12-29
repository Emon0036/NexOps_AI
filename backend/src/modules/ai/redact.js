/**
 * Removes contact details before text leaves for the provider: e-mail addresses and long digit
 * runs (phone, card or account numbers). Prices and quantities are short and stay.
 */
export function redactForProvider(text) {
  return String(text)
    .replace(/[\w.%+-]+@[\w-]+(?:\.[\w-]+)*\.[A-Za-z]{2,}/g, '[email]')
    .replace(/[+]?[\d০-৯](?:[\s-]?[\d০-৯]){7,}/g, '[number]');
}
