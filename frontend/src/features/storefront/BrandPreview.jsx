import { Search, ShoppingBag } from 'lucide-react';
import { accentTextColor, contrastRatio, isHexColor } from './storefrontApi.js';

const HEAD = { fontFamily: "'Fraunces Variable', 'Hind Siliguri', Georgia, serif" };

/**
 * A scaled-down rendering of the store's header and hero from the current (unsaved) form, so
 * the owner sees their logo, accent and copy together. It uses only the tenant's values.
 */
export function BrandPreview({ form, businessName }) {
  const accent = isHexColor(form.accentColor) ? form.accentColor.toLowerCase() : '#b4471f';
  const name = form.displayName.trim() || businessName;
  const onPaper = contrastRatio(accent, '#faf5ec');
  const title = form.heroTitle.trim() || name;
  const body = form.heroBody.trim() || form.tagline.trim();
  const button = { background: accent, color: accentTextColor(accent) };

  return (
    <figure className="m-0">
      <div
        className="overflow-hidden rounded-card border-[1.5px] border-edge bg-[#faf5ec] text-[#262019]"
        aria-hidden="true"
      >
        <div className="flex items-center justify-between gap-3 border-b border-[#e2d4bc] px-4 py-3">
          <span className="flex min-w-0 items-center gap-2">
            {form.logo ? (
              <img src={form.logo.url} alt="" className="h-7 max-w-[80px] object-contain" />
            ) : (
              <span
                className="grid size-6 shrink-0 -rotate-3 place-items-center rounded-[7px_7px_7px_2px] text-xs font-bold"
                style={{ ...HEAD, ...button }}
              >
                {[...name][0]?.toUpperCase()}
              </span>
            )}
            <span className="truncate text-[15px] font-bold" style={HEAD}>
              {name}
            </span>
          </span>
          <span className="flex items-center gap-3 text-[#6f6455]">
            <Search className="size-4" />
            <ShoppingBag className="size-4" />
          </span>
        </div>
        <div className="p-4">
          <div
            className="relative flex min-h-48 items-center overflow-hidden rounded-[18px_18px_18px_6px] border-[1.5px] border-[#262019] bg-[#2b2118] text-white"
            style={{ boxShadow: `4px 5px 0 ${accent}47` }}
          >
            {form.hero && (
              <img
                src={form.hero.url}
                alt=""
                className="absolute inset-0 h-full w-full object-cover opacity-90"
              />
            )}
            <div className="absolute inset-0 bg-linear-to-r from-[#2b2016]/90 to-[#2b2016]/20" />
            <div className="relative grid max-w-[80%] gap-2 p-4">
              <p className="line-clamp-3 text-xl leading-tight font-semibold" style={HEAD}>
                {title}
              </p>
              {body && <p className="line-clamp-3 text-xs text-[#f3e7d3]">{body}</p>}
              <span
                className="mt-1 inline-flex h-8 w-fit items-center rounded-full border-[1.5px] border-[#262019] px-4 text-xs font-bold"
                style={button}
              >
                Shop all products
              </span>
            </div>
          </div>
        </div>
      </div>
      <figcaption className="mt-2 text-xs text-muted">
        How your store header and home page open. Save to update the live store. A theme published
        in the store editor takes over from the accent here.
      </figcaption>
      {onPaper < 4.5 && (
        <p className="mt-2 text-xs text-warning" role="status">
          This accent is hard to read as text ({onPaper.toFixed(1)}:1; links need 4.5:1). The store
          darkens it for links; choose a darker shade to keep one colour everywhere.
        </p>
      )}
    </figure>
  );
}
