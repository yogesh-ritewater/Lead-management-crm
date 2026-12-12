import { Suspense } from "react";
import { AppHeader } from "@/components/app-header";
import { HeaderSkeleton } from "@/components/page-skeleton";
import { GetForms } from "@/components/get-forms";

/**
 * Every signed-in page sits in this group (the folder name doesn't show in the URL). The top bar lives here,
 * so it is drawn once and stays on screen while you move between pages; only the page below it reloads.
 */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <GetForms />
      <Suspense fallback={<HeaderSkeleton />}>
        <AppHeader />
      </Suspense>
      {children}
    </>
  );
}
