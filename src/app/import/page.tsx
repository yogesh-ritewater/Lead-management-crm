import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { desc, eq } from "drizzle-orm";
import { db, imports, users } from "@/db";
import { AppHeader } from "@/components/app-header";
import { requireUser } from "@/lib/dal";
import { ImportForm } from "./import-form";

export const metadata: Metadata = { title: "Import leads · Rite Solar Lead CRM" };

export default function ImportPage() {
  return (
    <main className="mx-auto w-full max-w-6xl p-6">
      <Suspense fallback={<div className="h-10" />}>
        <AppHeader />
      </Suspense>
      <h1 className="mt-6 text-2xl font-semibold">Import leads</h1>
      <p className="mt-1 text-sm text-zinc-500">
        Upload the day&apos;s lead file. New leads are saved to Unassigned and duplicates are skipped. No lead is lost:
        when a number can&apos;t be read, the lead is still saved, under Unassigned → Needs a number.
      </p>
      <Suspense fallback={<p className="mt-6 text-sm text-zinc-500">Loading…</p>}>
        <ImportBody />
      </Suspense>
    </main>
  );
}

async function ImportBody() {
  await requireUser("manager", "admin");
  return (
    <div className="mt-6 space-y-10">
      <ImportForm />
      <RecentImports />
    </div>
  );
}

async function RecentImports() {
  const rows = await db
    .select({
      id: imports.id,
      batchNo: imports.batchNo,
      batchDate: imports.batchDate,
      fileName: imports.fileName,
      source: imports.source,
      by: users.name,
      at: imports.uploadedAt,
      total: imports.rowsTotal,
      fresh: imports.rowsNew,
      dup: imports.rowsDuplicate,
      invalid: imports.rowsInvalid,
    })
    .from(imports)
    .leftJoin(users, eq(users.id, imports.uploadedBy))
    .orderBy(desc(imports.id))
    .limit(20);

  const fmt = new Intl.DateTimeFormat("en-IN", { timeStyle: "short", timeZone: "Asia/Kolkata" });

  return (
    <section>
      <h2 className="text-lg font-semibold">Recent imports</h2>
      {rows.length === 0 ? (
        <p className="mt-2 text-sm text-zinc-500">No files imported yet.</p>
      ) : (
        <div className="mt-3 overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
          <table className="w-full text-sm">
            <thead className="bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-900">
              <tr>
                {["Batch no.", "Date", "Time", "File", "Source", "By", "Rows", "New", "Duplicates", "Rejected"].map((h) => (
                  <th key={h} className="px-3 py-2 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap px-3 py-2 font-medium">
                    <Link href={`/leads/unassigned?tab=all&batch=${r.id}`} className="text-blue-700 hover:underline dark:text-blue-400">
                      {r.batchNo}
                    </Link>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">{r.batchDate.split("-").reverse().join("/")}</td>
                  <td className="whitespace-nowrap px-3 py-2">{fmt.format(r.at)}</td>
                  <td className="px-3 py-2">{r.fileName}</td>
                  <td className="px-3 py-2">{r.source ?? "—"}</td>
                  <td className="px-3 py-2">{r.by ?? "—"}</td>
                  <td className="px-3 py-2 tabular-nums">{r.total.toLocaleString("en-IN")}</td>
                  <td className="px-3 py-2 tabular-nums text-green-700">{r.fresh.toLocaleString("en-IN")}</td>
                  <td className="px-3 py-2 tabular-nums">{r.dup.toLocaleString("en-IN")}</td>
                  <td className="px-3 py-2 tabular-nums">{r.invalid.toLocaleString("en-IN")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
