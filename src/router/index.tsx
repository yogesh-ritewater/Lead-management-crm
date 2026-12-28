// Navigation helpers the screens use (Link, useRouter, usePathname…), on React Router, and useServerData for page data.
import { hashKey, useSuspenseQuery } from "@tanstack/react-query";
import { type ComponentProps, startTransition } from "react";
import {
  Link as RRLink,
  useLocation,
  useNavigate,
  useParams as useRRParams,
  useSearchParams as useRRSearchParams,
} from "react-router";
import { queryClient } from "./client";
import { loadedAt } from "./loaded-at";
import { quietly } from "./rpc";

export { NotFoundError } from "./rpc";

type LinkProps = Omit<ComponentProps<typeof RRLink>, "to"> & { href: string; prefetch?: boolean | null; scroll?: boolean };

export function Link({ href, prefetch: _p, scroll, ...rest }: LinkProps) {
  return <RRLink to={href} preventScrollReset={scroll === false} {...rest} />;
}

export function useRouter() {
  const navigate = useNavigate();
  return {
    push: (to: string, o?: { scroll?: boolean }) => startTransition(() => void navigate(to, { preventScrollReset: o?.scroll === false })),
    replace: (to: string, o?: { scroll?: boolean }) =>
      startTransition(() => void navigate(to, { replace: true, preventScrollReset: o?.scroll === false })),
    back: () => navigate(-1),
    /** Fetch the page's data again. */
    refresh: () => void queryClient.invalidateQueries(),
    prefetch: (_to: string) => {},
  };
}

export const usePathname = () => useLocation().pathname;
export const useSearchParams = () => useRRSearchParams()[0];
export const useParams = <T extends Record<string, string>>() => useRRParams() as T;

/** The page's query string as a plain object. */
export function useSearchObject<T extends Record<string, string | undefined>>(): T {
  return Object.fromEntries(useSearchParams()) as T;
}

/**
 * Loads a page's data from its server loader and suspends until it arrives (the <Suspense> fallback shows meanwhile).
 * Kept for 60 s, fetched again after any save, and kept up to date while the page is open:
 * every 10 s the app checks whether anything changed and loads it again if so (./live.ts).
 */
export function useServerData<A extends unknown[], R>(load: (...args: A) => Promise<R>, ...args: A): R {
  return useSuspenseQuery(serverQuery(load, args)).data as R;
}

/** Loads a page's data in the background (nothing shown), so opening that page later is instant. */
export function prefetchServerData<A extends unknown[], R>(load: (...args: A) => Promise<R>, ...args: A) {
  const q = serverQuery(load, args);
  void queryClient.prefetchQuery({ ...q, queryFn: () => quietly(q.queryFn) });
}

/** Pages showing who is active right now, which the check for changes leaves out: loaded again every 10 s. */
const ALWAYS_REFRESH = /#loadUsersPage$/;

function serverQuery<A extends unknown[], R>(load: (...args: A) => Promise<R>, args: A) {
  const id = (load as unknown as { $$id?: string }).$$id ?? load.name;
  const queryKey = [id, ...args];
  return {
    queryKey,
    // A refresh of data already on screen runs quietly (no loading bar); the page keeps showing until it arrives,
    // and unchanged data leaves the screen as it is.
    queryFn: async () => {
      const askedAt = Date.now();
      const run = async () => {
        const data = ((await load(...args)) ?? null) as R;
        loadedAt.set(hashKey(queryKey), askedAt);
        return data;
      };
      return queryClient.getQueryData(queryKey) === undefined ? run() : quietly(run);
    },
    refetchInterval: ALWAYS_REFRESH.test(id) ? 10_000 : (false as const),
  };
}
