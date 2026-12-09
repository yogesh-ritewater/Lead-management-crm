import type { Metadata } from "next";
import { Suspense } from "react";
import { PageTitle } from "@/components/ui";
import { requireUser } from "@/lib/dal";
import { MasterSheetForm } from "./master-sheet-form";
import { PageSkeleton } from "@/components/page-skeleton";

export const metadata: Metadata = { title: "Master sheet · Rite Solar Lead CRM" };

export default function MasterSheetPage() {
  return (
    <main className="mx-auto w-full max-w-6xl px-6 pb-6">
      <PageTitle
        title="Master sheet"
        sub={
          <>
        Upload the day&apos;s raw exports: VocalLabs, Raya, WhatsApp, Website, FE or any lead file with a phone column.
        The leads come out in the RS Maha Leads columns, one row per number, with leads already in the CRM taken out.
          </>
        }
      />
      <Suspense fallback={<PageSkeleton />}>
        <Body />
      </Suspense>
    </main>
  );
}

async function Body() {
  await requireUser("manager", "admin");
  return (
    <div className="mt-6">
      <MasterSheetForm />
    </div>
  );
}
