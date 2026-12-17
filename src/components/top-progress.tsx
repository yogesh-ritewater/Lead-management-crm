import { useEffect, useState, useSyncExternalStore } from "react";
import { useLocation } from "react-router";
import { busy } from "@/router/rpc";

/**
 * A thin bar along the top of the screen from the moment you click until the next screen is up (a menu item, a tab,
 * a filter, a lead, Back) and while a save waits on the server. The page under it never goes blank: the current
 * screen stays until the next one is ready. It appears only after 120 ms, so quick answers don't flash it.
 */
export function TopProgress() {
  const working = useSyncExternalStore(busy.subscribe, busy.count, () => 0) > 0;
  const location = useLocation();
  const here = location.pathname + location.search;
  // The address a page change started from: the bar runs while we are still on it (the router moves only once
  // the next screen is ready), and stops as soon as the address is anywhere else.
  const [from, setFrom] = useState<string | null>(null);
  const leaving = from !== null && from === here;
  useEffect(() => setFrom(null), [here]);

  useEffect(() => {
    const start = (url: URL) => {
      if (url.origin !== window.location.origin || url.pathname.startsWith("/api/")) return;
      if (url.pathname + url.search === window.location.pathname + window.location.search) return;
      setFrom(window.location.pathname + window.location.search);
    };
    // Capture phase: before the router's own handler takes the click.
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target || a.hasAttribute("download")) return;
      start(new URL(a.href, window.location.href));
    };
    const onSubmit = (e: SubmitEvent) => {
      const form = e.target as HTMLFormElement;
      if (form.method.toLowerCase() === "get" && !form.target) start(new URL(form.action || window.location.href, window.location.href));
    };
    // Back / Forward: the browser has already changed the address; the router follows once the screen is ready.
    const onPop = () => setFrom(here);
    document.addEventListener("click", onClick, true);
    document.addEventListener("submit", onSubmit, true);
    window.addEventListener("popstate", onPop);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("submit", onSubmit, true);
      window.removeEventListener("popstate", onPop);
    };
  }, [here]);
  // Never stick: a click that leads nowhere (or is cancelled) stops the bar after a while.
  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(() => setFrom(null), 20_000);
    return () => clearTimeout(t);
  }, [leaving]);

  const on = working || leaving;
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!on) return setShow(false);
    const t = setTimeout(() => setShow(true), 120);
    return () => clearTimeout(t);
  }, [on]);
  return (
    <div aria-hidden className={`top-progress ${show ? "top-progress-on" : ""}`}>
      <span />
    </div>
  );
}
