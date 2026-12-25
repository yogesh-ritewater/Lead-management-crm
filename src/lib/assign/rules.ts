// Checks for an assignment plan. Pure functions: the Assign today page runs them as the manager types,
// and the server runs them again before anything is written.

/** Leads given out only from this lead-date window (inclusive). null = no limit on that side. */
export type DateRange = { from: string | null; to: string | null };

export type Availability = {
  total: number; // unassigned leads in the range, all districts
  districts: { id: number; name: string; n: number }[]; // the same, per district (leads with no district are only in total)
};

export type Ask = { userId: number; name: string; count: number };

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export const isDay = (s: unknown): s is string =>
  typeof s === "string" && DAY_RE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) &&
  new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

/** Cleans a date range from the URL or the page. Returns an error when it cannot be used. */
export function readRange(from: unknown, to: unknown): { range: DateRange; error?: string } {
  const f = from === "" || from == null ? null : from;
  const t = to === "" || to == null ? null : to;
  if (f !== null && !isDay(f)) return { range: { from: null, to: null }, error: "The From date is not a valid date." };
  if (t !== null && !isDay(t)) return { range: { from: null, to: null }, error: "The To date is not a valid date." };
  if (f && t && f > t) return { range: { from: f, to: t }, error: "The From date is after the To date." };
  return { range: { from: f, to: t } };
}

const fmt = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });

/** "for 03 Oct 2026 – 04 Oct 2026", "from 03 Oct 2026", "in all dates". */
export function rangeLabel(r: DateRange) {
  if (r.from && r.to) return r.from === r.to ? `for ${fmt(r.from)}` : `for ${fmt(r.from)} – ${fmt(r.to)}`;
  if (r.from) return `from ${fmt(r.from)} onwards`;
  if (r.to) return `up to ${fmt(r.to)}`;
  return "across all dates";
}

/**
 * Everything that would make the plan impossible: bad numbers, someone twice, or more leads asked for than
 * there are. (Leads are then given by district; see pick() in the assign service.)
 */
export function planErrors(asks: Ask[], avail: Availability, range: DateRange): string[] {
  const errors: string[] = [];
  const where = rangeLabel(range);

  for (const a of asks) {
    if (!Number.isInteger(a.count) || a.count < 0) errors.push(`${a.name}: type a whole number of leads (0 or more).`);
  }
  const wanted = asks.filter((a) => Number.isInteger(a.count) && a.count > 0);

  const seen = new Set<number>();
  for (const a of wanted) {
    if (seen.has(a.userId)) errors.push(`${a.name} appears twice in the plan.`);
    seen.add(a.userId);
  }

  const total = wanted.reduce((s, a) => s + a.count, 0);
  if (total > avail.total)
    errors.push(
      `Only ${avail.total.toLocaleString("en-IN")} unassigned leads are available ${where}. ` +
        `You asked for ${total.toLocaleString("en-IN")} in all.`,
    );
  return errors;
}

/** What a typed box holds: a whole number ≥ 0, or NaN when it is not one (empty counts as 0). */
export function readCount(v: string): number {
  if (v.trim() === "") return 0;
  const x = Number(v);
  return Number.isInteger(x) && x >= 0 ? x : Number.NaN;
}

/** "today" or "tomorrow" (the next working day): which day Assign gives leads for. */
export type AssignFor = "today" | "tomorrow";
export const readFor = (v: unknown): AssignFor => (v === "tomorrow" ? "tomorrow" : "today");

/**
 * Lead sources a telecaller can be given first on Assign today (optional, one per telecaller): the source groups of
 * the Leads page (sourceGroup in src/lib/lead-source.ts, same names), without those brought in by people (Employee
 * referral, FE, CP) and without Unmapped. Kept here as plain names so the browser can use the list too.
 */
export const PREFERRED_SOURCES = ["Inbound", "WhatsApp", "Raya", "Meta Ads", "Personaly", "Interakt", "Website"] as const;
export type PreferredSource = (typeof PREFERRED_SOURCES)[number];
/** Any case or spacing ("Whatsapp" saved before counts as WhatsApp, "VL" as Inbound). */
export const readSource = (v: unknown): PreferredSource | null => {
  const k = typeof v === "string" ? v.replace(/\s+/g, "").toLowerCase() : "";
  if (k === "vl") return "Inbound";
  return PREFERRED_SOURCES.find((s) => s.replace(/\s+/g, "").toLowerCase() === k) ?? null;
};

/**
 * Whether a lead is of the chosen source. `group` is the lead's source as the Leads page groups it (sourceGroup in
 * src/lib/lead-source.ts: "WhatsApp", "Meta Ads", "Website", "Inbound"…), so both pages always agree: any spelling
 * (Whatsapp / whats app, MetaAdvt / Meta Advt, "Inbound call"…) counts, and every "VL…" lead is Inbound.
 */
export function sourceIs(group: string | null, want: PreferredSource): boolean {
  return group === want;
}
