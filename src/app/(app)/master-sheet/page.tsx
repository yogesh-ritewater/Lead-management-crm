import { useServerData } from "@/router";
import { Suspense } from "react";
import { PageTitle } from "@/components/ui";
import { MasterSheetForm } from "./master-sheet-form";
import { PageSkeleton } from "@/components/page-skeleton";
import { loadMasterSheetPage } from "./page.data";

const TITLE = "Master sheet · Rite Solar Lead CRM";

export default function MasterSheetPage() {
  return (
    <main className="mx-auto w-full max-w-6xl px-6 pb-6">
      <title>{TITLE}</title>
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

function Body() {
  useServerData(loadMasterSheetPage);
  return (
    <div className="mt-6">
      <MasterSheetForm />
    </div>
  );
}
