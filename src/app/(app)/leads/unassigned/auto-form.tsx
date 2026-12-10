"use client";

// The Leads filter bar: changing any dropdown or date updates the list right away (no Filter button).
// The search box handles its own typing (with a short pause), so it is skipped here.
import { usePathname, useRouter } from "next/navigation";
import { useTransition, type ReactNode } from "react";

export function AutoForm({ className, children }: { className: string; children: ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const [pending, start] = useTransition();

  const apply = (form: HTMLFormElement) => {
    const p = new URLSearchParams();
    for (const [k, v] of new FormData(form)) if (typeof v === "string" && v.trim()) p.set(k, v.trim());
    start(() => router.replace(`${path}?${p}`, { scroll: false }));
  };

  return (
    <form
      className={className}
      onChange={(e) => {
        if ((e.target as unknown as HTMLInputElement).name !== "q") apply(e.currentTarget);
      }}
      onSubmit={(e) => {
        e.preventDefault();
        apply(e.currentTarget);
      }}
      aria-busy={pending}
    >
      {children}
      {pending && <span className="text-xs text-zinc-500">Updating…</span>}
    </form>
  );
}
