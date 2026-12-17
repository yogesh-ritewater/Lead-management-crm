import { Link } from "@/router";

/** Leads page: the lead lists, or the full breakdown of the last 5 days' calls in the tracker sheet's layout. */
export function LeadsSwitch({ on }: { on: "leads" | "breakdown" }) {
  const cls = (me: boolean) => `tab ${me ? "tab-on" : ""}`;
  return (
    <div className="tabs mt-3 w-fit">
      <Link href="/leads/unassigned" className={cls(on === "leads")}>
        Leads
      </Link>
      <Link href="/leads/breakdown" className={cls(on === "breakdown")}>
        Full breakdown
      </Link>
    </div>
  );
}
