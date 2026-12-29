/**
 * Where to go after signing in. Only a path inside the same store is accepted, so a crafted
 * `?next=` can never send a shopper to another site or another store.
 */
export function safeReturnPath(slug, raw) {
  const home = `/store/${slug}/account`;
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 512) return home;
  // Backslashes and control characters are refused (browsers normalise "\" to "/").
  // eslint-disable-next-line no-control-regex -- refusing control characters is the point
  if (/[\\\u0000-\u001f\u007f]/.test(raw)) return home;
  let url;
  try {
    url = new URL(raw, 'https://store.invalid');
  } catch {
    return home;
  }
  if (url.origin !== 'https://store.invalid' || !raw.startsWith('/')) return home;
  const prefix = `/store/${slug}`;
  if (url.pathname !== prefix && !url.pathname.startsWith(`${prefix}/`)) return home;
  // The auth pages themselves would loop.
  if (
    /^\/store\/[^/]+\/account\/(sign-in|register|forgot-password|reset|verify)\b/.test(url.pathname)
  )
    return home;
  return `${url.pathname}${url.search}${url.hash}`;
}

/** The sign-in page, remembering where the shopper was. */
export function signInPath(slug, next) {
  const target = safeReturnPath(slug, next);
  return target === `/store/${slug}/account`
    ? `/store/${slug}/account/sign-in`
    : `/store/${slug}/account/sign-in?next=${encodeURIComponent(target)}`;
}
