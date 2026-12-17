/**
 * The lead page (src/pages/lead). Its loading is handled by the one loading area in src/layouts/app-layout.tsx,
 * so moving from a list to a lead, or "Save & next lead", keeps the current screen until the next one is ready.
 */
export default function LeadLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
