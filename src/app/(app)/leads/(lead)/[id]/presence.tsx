"use client";

import { useEffect } from "react";
import { leavePresence, pingPresence } from "./actions";

/**
 * Tells the server this lead is open on her screen: now, then every 30 seconds while the tab is visible.
 * Leaving the page clears it. A closed tab simply stops reporting, and Assign today then shows the lead as "last seen".
 */
export function Presence({ leadId }: { leadId: number }) {
  useEffect(() => {
    const ping = () => {
      if (document.visibilityState === "visible") pingPresence(leadId).catch(() => {});
    };
    ping();
    const t = setInterval(ping, 30_000);
    document.addEventListener("visibilitychange", ping);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", ping);
      leavePresence(leadId).catch(() => {});
    };
  }, [leadId]);
  return null;
}
