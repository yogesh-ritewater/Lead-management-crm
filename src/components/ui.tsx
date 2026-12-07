// Small shared building blocks for screens.
import type { ReactNode } from "react";

export function Alert({ tone, children }: { tone: "red" | "green" | "amber"; children: ReactNode }) {
  const cls = {
    red: "border-red-200 bg-red-50 text-red-800",
    green: "border-green-200 bg-green-50 text-green-800",
    amber: "border-amber-200 bg-amber-50 text-amber-900",
  }[tone];
  return (
    <div role={tone === "red" ? "alert" : "status"} className={`rounded-md border px-4 py-3 text-sm ${cls}`}>
      {children}
    </div>
  );
}

export const th = "px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-blue-900/70";
export const td = "whitespace-nowrap px-3 py-2";
export const tableWrap = "overflow-x-auto rounded-xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800";
export const theadCls = "bg-blue-50/70";
export const tbodyCls = "divide-y divide-zinc-100 dark:divide-zinc-800";

export function PageTitle({ title, sub }: { title: string; sub?: ReactNode }) {
  return (
    <div className="mt-8 border-l-4 border-brand pl-3">
      <h1 className="text-2xl font-semibold">{title}</h1>
      {sub && <p className="mt-1 text-sm text-zinc-500">{sub}</p>}
    </div>
  );
}

export const n = (v: number) => v.toLocaleString("en-IN");

/** Share as a percentage: "4.5%", or "0.35%" below 10%. */
export const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(a / b < 0.1 ? 2 : 1)}%` : "—");
