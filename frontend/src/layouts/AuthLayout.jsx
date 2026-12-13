import { Sparkles } from 'lucide-react';
import { Suspense } from 'react';
import { Outlet } from 'react-router';
import { NexLogo } from '../shared/ui/brand.jsx';
import { PageSkeleton } from '../shared/ui/states.jsx';

/** Split layout from the design: form on the left, brand panel on large screens. */
export function AuthLayout() {
  return (
    <div className="grid min-h-full lg:grid-cols-[1fr_minmax(0,600px)]">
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
      <div className="hidden p-3 lg:block" aria-hidden="true">
        <div className="relative flex h-full flex-col overflow-hidden rounded-[28px] bg-ink p-12 text-white">
          <div className="absolute -top-40 -right-24 size-[520px] rounded-full bg-[#6F3FFD] opacity-60 blur-[130px]" />
          <div className="absolute top-1/3 -left-24 size-80 rounded-full bg-[#D295FE] opacity-25 blur-[110px]" />
          <div className="absolute -bottom-24 right-10 size-64 rounded-full bg-[#D2FF57] opacity-15 blur-[100px]" />
          <div className="relative">
            <span className="inline-flex h-7 items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 text-[11.5px] font-medium text-white/85 backdrop-blur">
              <span className="size-1.5 rounded-full bg-[#D2FF57]" />
              One Platform. Every Sale. Smarter Business.
            </span>
            <p className="mt-8 text-[40px] leading-[1.1] font-semibold tracking-[-0.03em]">
              The commerce operating system for{' '}
              <span className="bg-gradient-to-r from-[#D295FE] to-[#a98bff] bg-clip-text text-transparent">
                Bangladeshi sellers.
              </span>
            </p>
            <p className="mt-5 max-w-md text-[15px] leading-relaxed text-white/65">
              Customers, orders, inventory and your Facebook inbox in one place, with an AI teammate
              that drafts replies for your approval.
            </p>
          </div>
          <div className="relative mt-auto ml-8 rounded-[22px] border border-white/10 bg-white/[0.07] p-5 backdrop-blur-xl">
            <div className="flex items-center gap-2 text-[12px] text-white/70">
              <span className="grid size-6 place-items-center rounded-full bg-[#D2FF57] text-[#121410]">
                <Sparkles className="size-3.5" />
              </span>
              AI reply suggestion (illustration)
            </div>
            <div className="mt-3 rounded-2xl rounded-tl-md bg-[#6F3FFD]/70 px-4 py-2.5 text-[13.5px]">
              “Vai black color L size available? Price koto?”
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
              <span className="rounded-full bg-white/10 px-2.5 py-1">Banglish</span>
              <span className="rounded-full bg-white/10 px-2.5 py-1">Product inquiry</span>
              <span className="rounded-full bg-[#D2FF57] px-2.5 py-1 font-semibold text-[#121410]">
                Needs human approval
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
