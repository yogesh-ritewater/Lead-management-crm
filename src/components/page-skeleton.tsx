/** Grey placeholder shown while a page's data loads, so the screen never goes blank. */
export function PageSkeleton() {
  return (
    <div className="mt-6 animate-pulse space-y-4" aria-busy="true" aria-label="Loading">
      <div className="grid gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-24 rounded-2xl bg-zinc-200/70" />
        ))}
      </div>
      <div className="h-10 w-1/3 rounded-lg bg-zinc-200/70" />
      <div className="space-y-2 rounded-2xl bg-white p-4 shadow-sm">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="h-6 rounded bg-zinc-200/70" />
        ))}
      </div>
    </div>
  );
}

/** The navy top bar as it looks before the signed-in user is known: same height, logo only. */
export function HeaderSkeleton() {
  return (
    <header className="border-b border-navy bg-navy text-sm text-white shadow-md">
      <div className="mx-auto flex h-[64px] max-w-7xl items-center gap-2 px-6">
        <svg viewBox="0 0 32 32" className="h-8 w-8 text-amber-400" aria-hidden>
          <circle cx="16" cy="16" r="6.5" fill="currentColor" />
          <g stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M16 2.5v4M16 25.5v4M2.5 16h4M25.5 16h4M6.5 6.5l2.8 2.8M22.7 22.7l2.8 2.8M6.5 25.5l2.8-2.8M22.7 9.3l2.8-2.8" />
          </g>
        </svg>
        <span className="text-base font-semibold leading-tight">
          Rite Solar
          <span className="block text-[11px] font-normal text-blue-200">Lead CRM</span>
        </span>
      </div>
    </header>
  );
}
