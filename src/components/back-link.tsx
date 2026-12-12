import { Link } from "@/router";
import { usePathname, useRouter, useSearchParams } from "@/router";
import { useEffect, useSyncExternalStore } from "react";

const KEY = "crm:lastPage";
const LIST = "crm:leadList";
const isLeadPage = (path: string) => /^\/leads\/\d+/.test(path);

/**
 * Remembers the last page that isn't a lead page (a queue, Assign today, Unassigned leads, Appointments…),
 * so a lead's "← Back" returns there. Kept per browser tab (sessionStorage). Rendered by the app header.
 */
export function PageMemory() {
  const path = usePathname();
  const query = useSearchParams().toString();
  useEffect(() => {
    if (!isLeadPage(path)) sessionStorage.setItem(KEY, query ? `${path}?${query}` : path);
  }, [path, query]);
  // Opening a lead from a list remembers that list's leads, in the order shown, for Previous / Next.
  useEffect(() => {
    if (isLeadPage(path)) return;
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href^='/leads/']");
      if (!a || !/^\/leads\/\d+$/.test(a.getAttribute("href") ?? "")) return;
      const ids: number[] = [];
      for (const x of document.querySelectorAll<HTMLAnchorElement>("a[href^='/leads/']")) {
        const m = /^\/leads\/(\d+)$/.exec(x.getAttribute("href") ?? "");
        if (m && x.offsetParent !== null && !ids.includes(+m[1])) ids.push(+m[1]);
      }
      sessionStorage.setItem(LIST, JSON.stringify(ids));
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [path]);
  return null;
}

/**
 * The list this lead was opened from (a queue tab, All my leads, Leads…): the next lead in it, in the order shown,
 * and the page to return to. Save & next follows that list. Null when the lead wasn't opened from a list
 * (e.g. opened in a new tab).
 */
export function listContext(leadId: number): { next: number | null; back: string } | null {
  const back = sessionStorage.getItem(KEY);
  if (!back || isLeadPage(back)) return null;
  let ids: number[] = [];
  try {
    ids = JSON.parse(sessionStorage.getItem(LIST) ?? "[]") as number[];
  } catch {}
  const i = ids.indexOf(leadId);
  if (i < 0) return null;
  return { next: ids[i + 1] ?? null, back };
}

/** "← Back" to the page the lead was opened from; `fallback` when there is none (e.g. opened in a new tab). */
export function BackLink({ fallback }: { fallback: string }) {
  const router = useRouter();
  return (
    <Link
      href={fallback}
      className="text-zinc-500 hover:underline"
      onClick={(e) => {
        const to = sessionStorage.getItem(KEY);
        if (to && !e.metaKey && !e.ctrlKey) {
          e.preventDefault();
          router.push(to);
        }
      }}
    >
      ← Back
    </Link>
  );
}

const noop = () => () => {};
/** "← Previous · 3 of 40 · Next →" through the list the lead was opened from (nothing when opened another way). */
export function LeadPager({ leadId }: { leadId: number }) {
  const raw = useSyncExternalStore(noop, () => sessionStorage.getItem(LIST), () => null);
  let ids: number[] = [];
  try {
    ids = raw ? (JSON.parse(raw) as number[]) : [];
  } catch {}
  const i = ids.indexOf(leadId);
  if (i < 0 || ids.length < 2) return null;
  const btn = "rounded-md border border-zinc-300 bg-white px-3 py-1 text-sm hover:bg-zinc-50";
  const off = "rounded-md border border-zinc-200 px-3 py-1 text-sm text-zinc-300";
  return (
    <div className="ml-auto flex items-center gap-2">
      {i > 0 ? <Link href={`/leads/${ids[i - 1]}`} className={btn}>← Previous</Link> : <span className={off}>← Previous</span>}
      <span className="text-xs text-zinc-500">
        {i + 1} of {ids.length}
      </span>
      {i < ids.length - 1 ? <Link href={`/leads/${ids[i + 1]}`} className={btn}>Next →</Link> : <span className={off}>Next →</span>}
    </div>
  );
}
