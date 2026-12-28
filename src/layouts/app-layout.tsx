import { Suspense } from "react";
import { AppHeader } from "@/components/app-header";
import { HeaderSkeleton, PageSkeleton } from "@/components/page-skeleton";
import { TopProgress } from "@/components/top-progress";
import { GetForms } from "@/components/get-forms";
import { useLiveUpdates } from "@/router/live";

/**
 * Every signed-in page sits in this group (the folder name doesn't show in the URL). The top bar lives here,
 * so it is drawn once and stays on screen while you move between pages; only the page below it reloads.
 */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  useLiveUpdates();
  return (
    <>
      <GetForms />
      <TopProgress />
      <Suspense fallback={<HeaderSkeleton />}>
        <AppHeader />
      </Suspense>
      {/* One loading area for every page. Page changes run as transitions, so once a page is on screen it stays
          there (with the top bar running) until the next page's data is ready: the spinner only shows on the very
          first load, never between clicks. */}
      <Suspense
        fallback={
          <main className="mx-auto w-full max-w-7xl px-6 pb-6">
            <PageSkeleton />
          </main>
        }
      >
        {children}
      </Suspense>
    </>
  );
}
