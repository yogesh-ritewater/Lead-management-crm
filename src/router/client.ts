import { QueryClient } from "@tanstack/react-query";

// A page opened in the last 60 s shows again at once when you go back to it (same as staleTimes.dynamic in Next).
// Saving anything clears it (src/router/rpc.ts), so changes still show straight away.
export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 60_000, gcTime: 5 * 60_000, retry: false, refetchOnWindowFocus: false } },
});

let nav: ((to: string, opts?: { replace?: boolean }) => void) | null = null;
export function setNavigator(fn: typeof nav) {
  nav = fn;
}
export function navigateTo(to: string, opts?: { replace?: boolean }) {
  if (nav) nav(to, opts);
  else window.location.assign(to);
}
