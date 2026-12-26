import { usePathname } from "@/router";
import { useEffect } from "react";
import { pingActive } from "@/pages/lead/actions";

/**
 * Every signed-in page reports "active" every 30 seconds while the tab is visible: the Users page shows it as last
 * active, and Assign today shows a telecaller as in the CRM between calls. A telecaller's lead pages report the lead
 * themselves (leadPagesReport), so they are left out here.
 */
export function ActivePing({ leadPagesReport }: { leadPagesReport: boolean }) {
  const path = usePathname();
  const onLead = leadPagesReport && /^\/leads\/\d+/.test(path);
  useEffect(() => {
    if (onLead) return;
    const ping = () => {
      if (document.visibilityState === "visible") pingActive().catch(() => {});
    };
    ping();
    const t = setInterval(ping, 30_000);
    document.addEventListener("visibilitychange", ping);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", ping);
    };
  }, [onLead, path]);
  return null;
}
