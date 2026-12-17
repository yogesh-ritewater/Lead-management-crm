// Small shared building blocks for screens.
import type { ReactNode } from "react";

export function Alert({ tone, children }: { tone: "red" | "green" | "amber"; children: ReactNode }) {
  const cls = {
    red: "border-red-200 bg-red-50 text-red-800",
    green: "border-green-200 bg-green-50 text-green-800",
    amber: "border-amber-200 bg-amber-50 text-amber-900",
  }[tone];
  return (
    <div role={tone === "red" ? "alert" : "status"} className={`rounded-md border px-3 py-2 text-sm ${cls}`}>
      {children}
    </div>
  );
}

// Tables: a white card with soft lines and compact cells (the Assign today design, used everywhere).
export const th = "whitespace-nowrap px-3 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-zinc-600";
export const td = "whitespace-nowrap px-3 py-2";
export const tableWrap = "overflow-x-auto border border-zinc-100 bg-white shadow-sm dark:border-zinc-800";
export const theadCls = "border-b border-zinc-200 bg-white";
export const tbodyCls = "divide-y divide-zinc-200 dark:divide-zinc-800";

// Line icons for page titles (24×24, stroke = current colour).
const ICONS = {
  calendar: "M3.5 10h17M8 3v4M16 3v4M4.5 5h15a1 1 0 0 1 1 1v13.5a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1ZM8 14h.01M12 14h.01M16 14h.01M8 17.5h.01M12 17.5h.01",
  check: "M3.5 10h17M8 3v4M16 3v4M4.5 5h15a1 1 0 0 1 1 1v13.5a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1ZM9 15l2 2 4-4",
  chart: "M4 20h16M7 16v-5M12 16V7M17 16v-8",
  users: "M16 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9.5 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM21 19v-1a4 4 0 0 0-3-3.9M15.5 4.1a3 3 0 0 1 0 5.8",
  list: "M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01",
  map: "M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11ZM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z",
  inbox: "M3.5 13.5 6 5h12l2.5 8.5M3.5 13.5V19h17v-5.5M3.5 13.5h5l1.5 2.5h4l1.5-2.5h5",
  upload: "M12 15V4M7.5 8.5 12 4l4.5 4.5M4 15v4h16v-4",
  box: "M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5v-9ZM3.5 7.5 12 12l8.5-4.5M12 12v9",
  phone: "M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z",
  page: "M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM14 3v5h5M9 13h6M9 17h6",
} as const;
export type IconName = keyof typeof ICONS;

export function Icon({ name, className = "h-5 w-5" }: { name: IconName; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d={ICONS[name]} />
    </svg>
  );
}

const TITLE_ICON: Record<string, IconName> = {
  "Assign today": "calendar",
  Dashboard: "chart",
  Appointments: "check",
  Users: "users",
  "Dropdown lists": "list",
  "Who got which leads": "list",
  "Telecaller districts": "map",
  "Unassigned leads": "inbox",
  "Sheet leads to sort out": "inbox",
  "Import leads": "upload",
  "Master sheet": "page",
  Batches: "box",
};

/** Page heading: an icon tile, a large title and a grey line under it. */
export function PageTitle({ title, sub, icon }: { title: ReactNode; sub?: ReactNode; icon?: IconName }) {
  const name = icon ?? (typeof title === "string" ? TITLE_ICON[title] : undefined) ?? "page";
  return (
    <div className="mt-5 flex items-center gap-4">
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
        <Icon name={name} className="h-6 w-6" />
      </div>
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">{title}</h1>
        {sub && <p className="mt-0.5 text-sm text-zinc-500">{sub}</p>}
      </div>
    </div>
  );
}

export const n = (v: number) => v.toLocaleString("en-IN");

/** Share as a percentage: "4.5%", or "0.35%" below 10%. */
export const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(a / b < 0.1 ? 2 : 1)}%` : "—");

/** The count on a filter tab (.tab): a soft pill, white on the chosen tab. */
export function TabCount({ n: c, on }: { n: number; on: boolean }) {
  return (
    <span className={`ml-1 rounded-full px-1.5 text-xs tabular-nums ${on ? "bg-white/20 text-white" : "bg-zinc-100 text-zinc-500"}`}>
      {n(c)}
    </span>
  );
}
