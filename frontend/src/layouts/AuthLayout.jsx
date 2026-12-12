import { Sparkles } from 'lucide-react';
import { Suspense } from 'react';
import { Outlet } from 'react-router';
import { NexLogo } from '../shared/ui/brand.jsx';
import { PageSkeleton } from '../shared/ui/states.jsx';

/** Split layout from the design: form on the left, brand panel on large screens. */
export function AuthLayout() {
  return (
    <div className="grid min-h-full lg:grid-cols-[1fr_minmax(0,560px)]">
      <div className="flex flex-col px-6 py-8 sm:px-12">
        <NexLogo />
        <main className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-sm animate-rise">
            <Suspense fallback={<PageSkeleton />}>
              <Outlet />
            </Suspense>
          </div>
        </main>
        <p className="text-xs text-muted">© {new Date().getFullYear()} NexOps AI · Preview build</p>
      </div>
      <div
        className="relative hidden overflow-hidden bg-[#14164A] p-12 text-white lg:flex lg:flex-col"
        aria-hidden="true"
      >
        <div className="absolute -top-32 -right-32 size-[460px] rounded-full bg-[#5B5FEF] opacity-40 blur-[120px]" />
        <div className="absolute bottom-0 left-0 size-72 rounded-full bg-[#22B8CF] opacity-20 blur-[100px]" />
        <div className="relative">
          <span className="inline-flex h-6 items-center rounded-md border border-white/15 bg-white/10 px-2 text-[11px] text-white/80">
            One Platform. Every Sale. Smarter Business.
          </span>
          <p className="mt-6 text-[34px] leading-[1.15] font-semibold tracking-tight">
            The commerce operating system for Bangladeshi sellers.
          </p>
          <p className="mt-4 max-w-md text-[14px] text-white/70">
            Customers, orders, inventory and your Facebook inbox in one place, with an AI teammate
            that drafts replies for your approval.
          </p>
        </div>
        <div className="relative mt-auto ml-10 rounded-xl border border-white/10 bg-white/[0.06] p-4 backdrop-blur">
          <div className="flex items-center gap-2 text-[12px] text-white/70">
            <Sparkles className="size-3.5 text-[#A5A8FF]" />
            AI reply suggestion (illustration)
          </div>
          <div className="mt-2 text-[13px]">“Vai black color L size available? Price koto?”</div>
          <div className="mt-2 flex gap-1.5 text-[11px]">
            <span className="rounded bg-white/10 px-1.5 py-0.5">Banglish</span>
            <span className="rounded bg-white/10 px-1.5 py-0.5">Product inquiry</span>
            <span className="rounded bg-amber-400/20 px-1.5 py-0.5 text-amber-200">
              Needs human approval
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
