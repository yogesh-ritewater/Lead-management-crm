import { Suspense } from "react";
import { PageSkeleton } from "@/components/page-skeleton";

/**
 * The lead page's loading boundary lives here, above the lead page (src/pages/lead), so it stays put from one lead to the next.
 * The skeleton shows only when a lead is first opened; on "Save & next lead" the lead she just saved stays on
 * screen ("Saving…") until the next one is ready, then is swapped straight in, with no loading screen.
 */
export default function LeadLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense
      fallback={
        <main className="mx-auto w-full max-w-7xl px-6 pb-6">
          <PageSkeleton />
        </main>
      }
    >
      {children}
    </Suspense>
  );
}
