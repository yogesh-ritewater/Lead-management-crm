import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AppHeader } from "@/components/app-header";
import { PageTitle, n, pct, tableWrap, tbodyCls, td, th, theadCls } from "@/components/ui";
import { districtOptions, districtUsage, listBatches, PLATFORMS } from "@/lib/batches/service";
import { requireUser } from "@/lib/dal";
import { formatDay, istDate } from "@/lib/day";
import { BatchForm, MasterInput } from "./forms";

export const metadata: Metadata = { title: "Batches · Rite Solar Lead CRM" };

type SP = Promise<{ tab?: string }>;

export default function BatchesPage({ searchParams }: { searchParams: SP }) {
  return (
    <main className="mx-auto w-full max-w-7xl p-6">
      <Suspense fallback={<div className="h-10" />}>
        <AppHeader />
      </Suspense>
      <Suspense fallback={<p className="mt-6 text-sm text-zinc-500">Loading…</p>}>
        <Body searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Body({ searchParams }: { searchParams: SP }) {
  const me = await requireUser("manager", "admin");
  const tab = (await searchParams).tab === "districts" ? "districts" : "batches";
  const [list, dists] = await Promise.all([listBatches(), districtOptions()]);

  return (
    <>
      <PageTitle title="Batches" />

      <details className="mt-4 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
        <summary className="cursor-pointer text-sm font-medium">Record a batch sent for calling</summary>
        <div className="mt-4">
          <BatchForm districts={dists} platforms={PLATFORMS} today={istDate()} />
        </div>
      </details>

      <div className="mt-5 flex flex-wrap gap-1 rounded-lg bg-zinc-100 p-1 text-sm dark:bg-zinc-900">
        {[
          { key: "batches", label: `Batches (${list.length})`, href: "/batches" },
          { key: "districts", label: "Contacts by district", href: "/batches?tab=districts" },
        ].map((t) => (
          <Link
            key={t.key}
            href={t.href}
            className={`rounded-md px-3 py-1.5 ${tab === t.key ? "bg-white font-medium shadow-sm dark:bg-zinc-700" : "text-zinc-600 dark:text-zinc-400"}`}
          >
            {t.label}
          </Link>
        ))}
      </div>

      <div className="mt-4">{tab === "batches" ? <BatchTable rows={list} /> : <Districts admin={me.role === "admin"} />}</div>
    </>
  );
}

function BatchTable({ rows }: { rows: Awaited<ReturnType<typeof listBatches>> }) {
  if (!rows.length) return <p className="text-sm text-zinc-500">No batches recorded yet.</p>;
  const head = ["Batch", "Sent on", "Platform", "District", "Size", "Leads", "Conversion", "Appointments", "Reports", "File"];
  return (
    <div className={tableWrap}>
      <table className="w-full text-sm">
        <thead className={theadCls}>
          <tr>
            {head.map((h) => (
              <th key={h} className={th}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className={tbodyCls}>
          {rows.map((b) => (
            <tr key={b.id}>
              <td className={td}>
                <Link href={`/batches/${b.id}`} className="text-blue-700 hover:underline dark:text-blue-400">
                  Batch {b.id}
                </Link>
              </td>
              <td className={`${td} whitespace-nowrap`}>{b.sentOn ? formatDay(b.sentOn) : "—"}</td>
              <td className={td}>{b.platform}</td>
              <td className={td}>{b.district ?? "—"}</td>
              <td className={`${td} tabular-nums`}>{n(b.size)}</td>
              <td className={`${td} tabular-nums`}>{n(b.leads)}</td>
              <td className={`${td} tabular-nums`}>{pct(b.leads, b.size)}</td>
              <td className={`${td} tabular-nums`}>{n(b.appointments)}</td>
              <td className={`${td} tabular-nums`}>{b.reports}</td>
              <td className={`${td} max-w-64 truncate text-zinc-500`} title={b.fileName ?? ""}>
                {b.fileName ?? "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

async function Districts({ admin }: { admin: boolean }) {
  const rows = await districtUsage();
  const head = ["District", "Batches", "Contacts used", "Master contacts", "Remaining"];
  return (
    <div className={tableWrap}>
      <table className="w-full text-sm">
        <thead className={theadCls}>
          <tr>
            {head.map((h) => (
              <th key={h} className={th}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className={tbodyCls}>
          {rows.map((d) => (
            <tr key={d.id}>
              <td className={td}>{d.name}</td>
              <td className={`${td} tabular-nums`}>{d.batches || ""}</td>
              <td className={`${td} tabular-nums`}>{d.used ? n(d.used) : ""}</td>
              <td className={`${td} tabular-nums`}>
                {admin ? <MasterInput districtId={d.id} value={d.master} /> : d.master != null ? n(d.master) : "—"}
              </td>
              <td className={`${td} tabular-nums`}>
                {d.master != null ? (
                  <span className={d.master - d.used <= 0 ? "text-red-600" : ""}>{n(Math.max(0, d.master - d.used))}</span>
                ) : (
                  "—"
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
