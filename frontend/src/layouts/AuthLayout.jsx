import { Sparkles } from 'lucide-react';
import { Suspense } from 'react';
import { Outlet } from 'react-router';
import { NexLogo } from '../shared/ui/brand.jsx';
import { PageSkeleton } from '../shared/ui/states.jsx';

/** Sign-in pages in the store's style: a paper card, and a dark hero panel on large screens. */
export function AuthLayout() {
  return (
    <div className="grid min-h-full lg:grid-cols-2">
      <div className="flex flex-col px-4 py-6 sm:px-10 sm:py-8">
        <NexLogo />
        <main className="flex flex-1 items-center justify-center py-8">
          <div className="w-full max-w-[460px] animate-rise rounded-card border-[1.5px] border-edge bg-surface p-6 shadow-card sm:p-9">
            <Suspense fallback={<PageSkeleton />}>
              <Outlet />
            </Suspense>
          </div>
        </main>
        <p className="text-xs text-muted">© {new Date().getFullYear()} NexOps AI · Preview build</p>
      </div>
      {/* Illustration only. Its colours stay the same in dark mode, like the store's hero. */}
      <div className="hidden py-6 pr-9 pl-2 lg:flex" aria-hidden="true">
        <div className="flex flex-1 flex-col justify-between gap-10 rounded-[32px_32px_32px_10px] border-[1.5px] border-[#262019] bg-[#2b2118] p-10 text-[#fffdf8] shadow-[9px_10px_0_color-mix(in_srgb,#b4471f_28%,transparent)] xl:p-14">
          <div>
            <p className="font-head text-[40px] leading-[1.08] font-semibold tracking-[-0.01em] xl:text-[52px]">
              One Platform. Every Sale.{' '}
              <em className="font-accent text-[#f6c177]">Smarter Business.</em>
            </p>
            <p className="mt-5 max-w-md text-base leading-relaxed text-[#f3e7d3]">
              Customers, orders, inventory and your Facebook inbox in one place, with an AI teammate
              that drafts replies for your approval.
            </p>
            <p className="mt-6 inline-block -rotate-2 font-hand text-[25px] leading-tight text-[#f6c177]">
              made for Bangladeshi sellers
            </p>
          </div>
          <div className="relative ml-auto w-full max-w-[400px] rotate-[1.2deg] rounded-[18px_18px_18px_7px] border-[1.5px] border-[#d8c6a6] bg-[#fffdf8] p-5 pt-7 text-[#262019] shadow-[5px_7px_0_rgb(0_0_0/0.35)]">
            <span className="absolute -top-3 left-1/2 h-6 w-24 -translate-x-1/2 -rotate-3 bg-[#e8c98f]/90" />
            <div className="flex items-center gap-2 text-xs font-bold text-[#6f6455]">
              <Sparkles className="size-3.5 text-[#b4471f]" />
              AI reply suggestion (illustration)
            </div>
            <p className="mt-3 font-head text-lg leading-snug font-semibold">
              “Vai black color L size available? Price koto?”
            </p>
            <div className="mt-4 flex flex-wrap gap-1.5 border-t border-dashed border-[#c9b48f] pt-4 text-xs font-bold">
              <span className="rounded-full bg-[#f3ebdc] px-2.5 py-1">Banglish</span>
              <span className="rounded-full bg-[#f3ebdc] px-2.5 py-1">Product inquiry</span>
              <span className="rounded-full bg-[#e8a33d] px-2.5 py-1 text-[#2b1a05]">
                Needs human approval
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
