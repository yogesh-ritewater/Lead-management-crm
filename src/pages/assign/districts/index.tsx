import { Fragment, useState } from "react";
import { Link, useSearchObject, useServerData } from "@/router";
import { Alert, n, PageTitle, tableWrap, th, theadCls } from "@/components/ui";
import { saveCover } from "./actions";
import { loadDistrictsPage } from "./data";

const TITLE = "Telecaller districts · Rite Solar Lead CRM";

type SP = { saved?: string };

export default function DistrictsPage() {
  const searchParams = useSearchObject<SP>();
  return (
    <main className="mx-auto w-full max-w-7xl px-6 pb-6">
      <title>{TITLE}</title>
      <>
        <Body searchParams={searchParams} />
      </>
    </main>
  );
}

const cell = "border-zinc-200 px-3 py-2";

function Body({ searchParams }: { searchParams: SP }) {
  const sp = searchParams;
  const { districts, links, telecallers } = useServerData(loadDistrictsPage);
  const on = new Set(links.map((l) => `${l.userId}_${l.districtId}`));
  const count = (uid: number) => links.filter((l) => l.userId === uid).length;

  // One section per state, in the order the states were added.
  const groups: { id: number; name: string; districts: typeof districts }[] = [];
  for (const d of districts) {
    let g = groups.find((x) => x.id === d.stateId);
    if (!g) groups.push((g = { id: d.stateId, name: d.state, districts: [] }));
    g.districts.push(d);
  }
  // Click a state to open or fold it. At first the top state is open, and any state with ticked districts.
  const [folded, setFolded] = useState<Record<number, boolean>>({});
  const isOpen = (id: number) =>
    folded[id] === undefined ? id === groups[0]?.id || districts.some((d) => d.stateId === id && links.some((l) => l.districtId === d.id)) : !folded[id];
  const sum = (list: typeof districts, k: "unassigned" | "total") => list.reduce((a, d) => a + d[k], 0);

  return (
    <>
      <PageTitle
        title="Telecaller districts"
        sub="Tick the districts each telecaller covers. Assign today gives her new leads from these districts first; leads with no district, or from a district nobody working today covers, are shared equally."
      />
      {sp.saved && (
        <div className="mt-4">
          <Alert tone="green">Saved. Assign today now uses these districts.</Alert>
        </div>
      )}
      {/* Keyed by the saved ticks: after saving, the boxes are redrawn from what was saved. */}
      <form key={[...on].sort().join(",")} action={saveCover} className="mt-5 space-y-4">
        <div className="flex items-center justify-end gap-3">
          <Link href="/assign" className="btn-ghost">
            Back to Assign today
          </Link>
          <button className="btn">Save districts</button>
        </div>
        <div className={tableWrap}>
          <table className="w-full text-sm">
            <thead className={`${theadCls} border-b border-zinc-200`}>
              <tr className="divide-x divide-zinc-200">
                <th className={th}>District</th>
                <th className={`${th} text-right`}>Unassigned</th>
                <th className={`${th} text-right`}>All leads</th>
                {telecallers.map((t) => (
                  <th key={t.id} className={`${th} text-center`}>
                    {t.name} <span className="font-normal normal-case text-zinc-500">({count(t.id)})</span>
                  </th>
                ))}
              </tr>
            </thead>
            {groups.map((g) => {
              const open = isOpen(g.id);
              return (
                <Fragment key={g.id}>
                  <tbody className="border-t border-zinc-200">
                    <tr className="divide-x divide-zinc-200 bg-blue-50 font-semibold">
                      <td className="border-zinc-200">
                        <button
                          type="button"
                          aria-expanded={open}
                          onClick={() => setFolded({ ...folded, [g.id]: open })}
                          className="flex w-full items-center gap-1.5 px-3 py-2 text-left whitespace-nowrap text-blue-900"
                        >
                          <svg viewBox="0 0 20 20" className={`h-4 w-4 shrink-0 transition-transform ${open ? "rotate-90" : ""}`} fill="currentColor" aria-hidden>
                            <path d="M7.2 4.8a.75.75 0 0 1 1.06 0l4.67 4.67a.75.75 0 0 1 0 1.06l-4.67 4.67a.75.75 0 1 1-1.06-1.06L11.34 10 7.2 5.86a.75.75 0 0 1 0-1.06Z" />
                          </svg>
                          {g.name} <span className="font-normal text-zinc-500">({g.districts.length} districts)</span>
                        </button>
                      </td>
                      <td className={`${cell} text-right tabular-nums`}>{n(sum(g.districts, "unassigned"))}</td>
                      <td className={`${cell} text-right tabular-nums text-zinc-500`}>{n(sum(g.districts, "total"))}</td>
                      {telecallers.map((t) => {
                        const c = g.districts.filter((d) => on.has(`${t.id}_${d.id}`)).length;
                        return (
                          <td key={t.id} title={`${t.name} covers ${c} in ${g.name}`} className={`${cell} text-center tabular-nums`}>
                            {c || <span className="font-normal text-zinc-300">—</span>}
                          </td>
                        );
                      })}
                    </tr>
                  </tbody>
                  {/* Folded rows are only hidden, never removed: their ticks are still sent when saving. */}
                  <tbody hidden={!open} className="divide-y divide-zinc-200 border-t border-zinc-200">
                    {g.districts.map((d) => (
                      <tr key={d.id} className="divide-x divide-zinc-200 hover:bg-blue-50/40">
                        <td className={`${cell} pl-8 font-medium`}>{d.name}</td>
                        <td className={`${cell} text-right tabular-nums`}>{d.unassigned ? n(d.unassigned) : <span className="text-zinc-300">—</span>}</td>
                        <td className={`${cell} text-right tabular-nums text-zinc-500`}>{n(d.total)}</td>
                        {telecallers.map((t) => (
                          <td key={t.id} className={`${cell} text-center`}>
                            <input
                              type="checkbox"
                              name={`c_${t.id}_${d.id}`}
                              defaultChecked={on.has(`${t.id}_${d.id}`)}
                              aria-label={`${t.name} covers ${d.name}, ${g.name}`}
                              className="h-4 w-4 accent-blue-600"
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </Fragment>
              );
            })}
          </table>
        </div>
        <div className="flex items-center justify-end gap-3">
          <Link href="/assign" className="btn-ghost">
            Back to Assign today
          </Link>
          <button className="btn">Save districts</button>
        </div>
      </form>
    </>
  );
}
