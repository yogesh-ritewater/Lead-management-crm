import { Link, useRouter, useSearchObject, useServerData } from "@/router";
import { Alert, n, PageTitle, TabCount } from "@/components/ui";
import { formatDay } from "@/lib/day";
import { RECALL_KINDS, type RecallKind, type RecallParams } from "@/lib/recall/rules";
import { loadRecallPage } from "./data";
import { RecallHistory } from "./history";
import { RecallTable } from "./recall-table";

type SP = RecallParams & { for?: string };
const field = "rounded-md border border-zinc-300 px-2 py-1.5 text-sm text-zinc-700";

/** Old leads from before the CRM (last called in the Google Sheet) that are worth another call. */
export default function RecallPage() {
  return (
    <main className="mx-auto w-full max-w-7xl px-6 pb-6">
      <title>Recall old leads · Rite Solar Lead CRM</title>
      <Body />
      <RecallHistory />
    </main>
  );
}

function Body() {
  const sp = useSearchObject<SP>();
  const params: SP = { kinds: sp.kinds, from: sp.from, to: sp.to, missed: sp.missed, for: sp.for };
  const { today, tomorrow, day, which, filter, error, counts, canAssign, people } = useServerData(loadRecallPage, params);
  const router = useRouter();

  const link = (change: Partial<SP>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...params, ...change })) if (v) q.set(k, v);
    const s = q.toString();
    return s ? `/recall?${s}` : "/recall";
  };
  const go = (change: Partial<SP>) => router.replace(link(change), { scroll: false });
  /** The address with this remark switched on or off (the last one can't be switched off). */
  const toggle = (k: RecallKind) => {
    const next = RECALL_KINDS.map((x) => x.key).filter((x) => (x === k ? !filter.kinds.includes(x) : filter.kinds.includes(x)));
    return link({ kinds: !next.length ? k : next.length === RECALL_KINDS.length ? undefined : next.join(",") });
  };
  const dayTab = (on: boolean) => `rounded-md px-3 py-1.5 text-sm font-medium ${on ? "bg-blue-600 text-white" : "text-zinc-600 hover:bg-zinc-100"}`;
  const filtered = !!(sp.kinds || sp.from || sp.to || sp.missed);

  return (
    <>
      <PageTitle
        title="Recall old leads"
        icon="phone"
        sub={
          <>
            {formatDay(day, true)} · <b className="font-semibold text-blue-600">{n(counts.total)}</b> old leads to recall
          </>
        }
      />

      <div className="mt-4 inline-flex gap-1 rounded-lg border border-zinc-200 bg-white p-1 shadow-sm">
        <Link href={link({ for: undefined })} className={dayTab(which === "today")}>
          Today
        </Link>
        <Link href={link({ for: "tomorrow" })} className={dayTab(which === "tomorrow")}>
          Tomorrow · {formatDay(tomorrow, true)}
        </Link>
      </div>

      <div className="mt-4 space-y-3 rounded-xl border border-zinc-100 bg-white px-4 py-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Last remark">
          <span className="mr-2 text-sm font-semibold text-zinc-900">Last remark</span>
          {RECALL_KINDS.map((k) => {
            const on = filter.kinds.includes(k.key);
            return (
              <Link key={k.key} href={toggle(k.key)} scroll={false} role="checkbox" aria-checked={on} className={`tab ${on ? "tab-on" : ""}`}>
                {on ? "✓ " : ""}
                {k.label} <TabCount n={counts.kinds[k.key]} on={on} />
              </Link>
            );
          })}
        </div>
        {/* These take effect on Apply. The key fills the boxes again when the applied filters change (Clear filters, Back). */}
        <form
          key={[sp.from, sp.to, sp.missed].join("|")}
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const v = (k: string) => String(f.get(k) ?? "") || undefined;
            go({ from: v("from"), to: v("to"), missed: v("missed") });
          }}
          className="flex flex-wrap items-end gap-x-4 gap-y-2"
        >
          <label className="text-sm">
            <span className="mb-0.5 block text-xs text-zinc-600">Last called from</span>
            <input type="date" name="from" defaultValue={sp.from ?? ""} max={today} className={field} />
          </label>
          <label className="text-sm">
            <span className="mb-0.5 block text-xs text-zinc-600">Last called to</span>
            <input type="date" name="to" defaultValue={sp.to ?? ""} max={today} className={field} />
          </label>
          <label className="flex items-center gap-2 py-1.5 text-sm text-zinc-700">
            <input type="checkbox" name="missed" value="1" defaultChecked={filter.missed} />
            Given, not called ({n(counts.missed)})
          </label>
          <button className="btn">Apply</button>
          {filtered && (
            <Link href={which === "tomorrow" ? "/recall?for=tomorrow" : "/recall"} className="py-1.5 text-sm text-zinc-500 hover:underline">
              Clear filters
            </Link>
          )}
        </form>
      </div>

      {error && (
        <div className="mt-4">
          <Alert tone="red">{error} Showing all dates until it is fixed.</Alert>
        </div>
      )}

      <RecallTable key={which} people={people} waiting={counts.waiting} sources={counts.sources} total={counts.total} params={params} day={day} which={which} canAssign={canAssign && !error} />
    </>
  );
}
