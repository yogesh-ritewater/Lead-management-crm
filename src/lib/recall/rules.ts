// Recall old leads: the choices on the page and how leads are shared out. Pure functions, used by page and server.
import { isDay, type PreferredSource, sourceIs } from "@/lib/assign/rules";

/** What the last call in the Google Sheet ended with. `key` is used in the page address. */
export const RECALL_KINDS = [
  { key: "noanswer", label: "Not answer" },
  { key: "busy", label: "Busy" },
  { key: "callback", label: "Callback" },
  { key: "switched", label: "Switch off" },
] as const;
export type RecallKind = (typeof RECALL_KINDS)[number]["key"];
export const kindLabel = (k: string) => RECALL_KINDS.find((x) => x.key === k)?.label ?? k;

/** Most recall leads one telecaller can be given in one go. */
export const MAX_PER_PERSON = 500;

/** The history line each recall writes, with its day: also how a lead given by a recall is recognised. */
export const recallNote = (day: string) => `Recall of an old lead, to call on ${day}`;

export type RecallFilter = {
  kinds: RecallKind[];
  /** Last called on these days (inclusive). null = no limit on that side. */
  from: string | null;
  to: string | null;
  /** Only leads recalled before that were not called on their day. */
  missed: boolean;
};

export type RecallParams = { kinds?: string; from?: string; to?: string; missed?: string };

/** Reads the filters from the page address. No (known) remark chosen = all four. */
export function readFilter(p: RecallParams): { filter: RecallFilter; error?: string } {
  const chosen = String(p.kinds ?? "").split(",");
  const kinds = RECALL_KINDS.map((k) => k.key).filter((k) => chosen.includes(k));
  const filter: RecallFilter = {
    kinds: kinds.length ? kinds : RECALL_KINDS.map((k) => k.key),
    from: null,
    to: null,
    missed: p.missed === "1",
  };
  if (p.from && !isDay(p.from)) return { filter, error: "The From date is not a valid date." };
  if (p.to && !isDay(p.to)) return { filter, error: "The To date is not a valid date." };
  if (p.from && p.to && p.from > p.to) return { filter, error: "The From date is after the To date." };
  return { filter: { ...filter, from: p.from || null, to: p.to || null } };
}

/** source = the lead source she is given first (null = any). */
export type RecallAsk = { userId: number; count: number; source: PreferredSource | null };

/**
 * Shares the leads out, in the same order as Assign today (pick() in the assign service). For each telecaller:
 * 1. leads of her lead source: from her districts, then shared ones; 2. any source: from her districts, then shared
 * ones; 3. whatever is left, her source first. Shared = no district, or a district nobody in this plan covers;
 * for someone with no districts set, every lead is shared. Nobody gets more than her number, no lead goes twice.
 */
export function shareOut(
  pool: { id: number; districtId: number | null; source: string | null }[],
  asks: RecallAsk[],
  districtsOf: Map<number, Set<number>>,
): Map<number, number[]> {
  const wanted = asks.filter((a) => a.count > 0);
  const out = new Map<number, number[]>(wanted.map((a) => [a.userId, []]));
  const covered = new Set(wanted.flatMap((a) => [...(districtsOf.get(a.userId) ?? [])]));
  const taken = new Set<number>();
  const own = (u: number, d: number | null) => d !== null && !!districtsOf.get(u)?.has(d);
  const shared = (u: number, d: number | null) => !districtsOf.get(u)?.size || d === null || !covered.has(d);
  const any = () => true;
  const passes: { ok: (userId: number, d: number | null) => boolean; bySource: boolean }[] = [
    { ok: own, bySource: true },
    { ok: shared, bySource: true },
    { ok: own, bySource: false },
    { ok: shared, bySource: false },
    { ok: any, bySource: true },
    { ok: any, bySource: false },
  ];
  for (const { ok, bySource } of passes)
    for (const a of wanted) {
      if (bySource && !a.source) continue;
      const list = out.get(a.userId)!;
      for (const l of pool) {
        if (list.length >= a.count) break;
        if (taken.has(l.id) || !ok(a.userId, l.districtId) || (bySource && !sourceIs(l.source, a.source!))) continue;
        taken.add(l.id);
        list.push(l.id);
      }
    }
  return out;
}
