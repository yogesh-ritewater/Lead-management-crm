// Keeps open pages up to date: every 10 s one tiny request asks whether anything changed, and only then is the data on
// screen loaded again (quietly, no loading bar). Asking costs the server far less than loading every page each time.
import { useEffect } from "react";
import { loadDataVersion } from "@/layouts/live.data";
import { queryClient } from "./client";
import { loadedAt } from "./loaded-at";
import { quietly } from "./rpc";

/** How often an open page checks for changes (only while the browser tab is in front). */
const CHECK_MS = 10_000;
/** Data on screen is loaded again after this long even if nothing seems to have changed. */
const MAX_AGE_MS = 2 * 60_000;

export function useLiveUpdates() {
  useEffect(() => {
    let version: string | undefined;
    let changedAt = Date.now();
    let checking = false;
    const check = async () => {
      if (document.visibilityState !== "visible" || checking) return;
      checking = true;
      try {
        const v = await quietly(() => loadDataVersion());
        if (!v) return; // signed out: the browser is on its way to the login page
        const now = Date.now();
        if (v !== version) {
          version = v;
          changedAt = now;
        }
        // Everything on screen that was asked for before the last change (also a page reopened from the 60 s copy).
        void queryClient.refetchQueries(
          {
            type: "active",
            predicate: (q) => {
              const at = loadedAt.get(q.queryHash) ?? 0;
              return at < changedAt || at < now - MAX_AGE_MS;
            },
          },
          { cancelRefetch: false },
        );
      } catch {
        // No connection just now: the next check tries again.
      } finally {
        checking = false;
      }
    };
    const t = setInterval(check, CHECK_MS);
    return () => clearInterval(t);
  }, []);
}
