import type { Metadata } from "next";
import { Suspense } from "react";
import { AppHeader } from "@/components/app-header";
import { requireUser } from "@/lib/dal";
import { MasterSheetForm } from "./master-sheet-form";

export const metadata: Metadata = { title: "Master sheet · Rite Solar Lead CRM" };

export default function MasterSheetPage() {
  return (
    <main className="mx-auto w-full max-w-6xl p-6">
      <Suspense fallback={<div className="h-10" />}>
        <AppHeader />
      </Suspense>
      <h1 className="mt-6 text-2xl font-semibold">Master sheet</h1>
      <p className="mt-1 text-sm text-zinc-500">
        Upload the day&apos;s raw exports: VocalLabs, Raya, WhatsApp, Website, FE or any lead file with a phone column.
        The leads come out in the RS Maha Leads columns, one row per number, with leads already in the CRM taken out.
      </p>
      <Suspense fallback={<p className="mt-6 text-sm text-zinc-500">Loading…</p>}>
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
