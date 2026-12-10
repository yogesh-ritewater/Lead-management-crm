"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { pingActive } from "@/app/(app)/leads/(lead)/[id]/actions";

/**
 * A telecaller's pages other than a lead (My queue, All my leads) report "active" every 30 seconds while the tab
 * is visible, so Assign today can show her as in the CRM between calls. Lead pages report the lead themselves.
 */
export function ActivePing() {
  const path = usePathname();
  const onLead = /^\/leads\/\d+/.test(path);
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
