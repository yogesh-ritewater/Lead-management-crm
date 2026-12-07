import { Suspense } from "react";
import { sql } from "drizzle-orm";
import { db, districts, leads, users } from "@/db";
import { requireUser } from "@/lib/dal";
import { AppHeader } from "@/components/app-header";

// Temporary start page: proves the app can reach PostgreSQL through Drizzle.
export default function Home() {
  return (
    <main className="mx-auto w-full max-w-6xl p-6">
      <Suspense fallback={<div className="h-10" />}>
        <AppHeader />
      </Suspense>
      <h1 className="mt-6 text-2xl font-semibold">Overview</h1>
      <Suspense fallback={<p className="mt-6 text-sm text-zinc-500">Loading database counts…</p>}>
        <DbStats />
      </Suspense>
    </main>
  );
}

async function DbStats() {
  await requireUser(); // the counts are for signed-in users only

  const [userCount, districtCount, leadCount, unassigned] = await Promise.all([
    db.$count(users),
    db.$count(districts),
    db.$count(leads),
    db.$count(leads, sql`${leads.ownerId} is null`),
  ]);

  const stats = [
    { label: "Users", value: userCount },
    { label: "Districts", value: districtCount },
    { label: "Leads", value: leadCount },
    { label: "Unassigned leads", value: unassigned },
  ];

  return (
    <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
      {stats.map((s) => (
        <div key={s.label} className="rounded-lg border border-zinc-200 p-4">
          <div className="text-xs uppercase tracking-wide text-zinc-500">{s.label}</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums">{s.value.toLocaleString("en-IN")}</div>
        </div>
      ))}
    </div>
  );
}
