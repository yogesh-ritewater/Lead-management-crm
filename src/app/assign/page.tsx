import type { Metadata } from "next";
import { Suspense } from "react";
import { AppHeader } from "@/components/app-header";
import { PageTitle } from "@/components/ui";
import { getPlan } from "@/lib/assign/service";
import { requireUser } from "@/lib/dal";
import { formatDay, istDate } from "@/lib/day";
import { AssignTable } from "./assign-table";

export const metadata: Metadata = { title: "Assign today · Rite Solar Lead CRM" };

export default function AssignPage() {
  return (
    <main className="mx-auto w-full max-w-7xl p-6">
      <Suspense fallback={<div className="h-10" />}>
        <AppHeader />
      </Suspense>
      <Suspense fallback={<p className="mt-6 text-sm text-zinc-500">Loading…</p>}>
        <AssignBody />
      </Suspense>
    </main>
  );
}

async function AssignBody() {
  await requireUser("manager", "admin");
  const day = istDate();
  const { rows, unassigned } = await getPlan(day);
  return (
    <>
      <PageTitle
        title="Assign today"
        sub={
          <>
            {formatDay(day, true)} · {unassigned.toLocaleString("en-IN")} unassigned leads waiting
          </>
        }
      />
      <AssignTable key={JSON.stringify(rows)} rows={rows} unassigned={unassigned} />
    </>
  );
}
