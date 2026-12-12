// The few Next.js client APIs the screens use (next/link, next/navigation), on React Router.
import { useSuspenseQuery } from "@tanstack/react-query";
import { type ComponentProps, startTransition } from "react";
import {
  Link as RRLink,
  useLocation,
  useNavigate,
  useParams as useRRParams,
  useSearchParams as useRRSearchParams,
} from "react-router";
import { queryClient } from "./client";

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
    /** Fetch the page's data again (Next's router.refresh()). */
    refresh: () => void queryClient.invalidateQueries(),
    prefetch: (_to: string) => {},
  };
}

export const usePathname = () => useLocation().pathname;
export const useSearchParams = () => useRRSearchParams()[0];
export const useParams = <T extends Record<string, string>>() => useRRParams() as T;

/** The page's query string as a plain object (Next's searchParams prop). */
export function useSearchObject<T extends Record<string, string | undefined>>(): T {
  return Object.fromEntries(useSearchParams()) as T;
}

/**
 * Loads a page's data from its server loader and suspends until it arrives (the <Suspense> fallback shows meanwhile).
 * Kept for 60 s, and fetched again after any save.
 */
export function useServerData<A extends unknown[], R>(load: (...args: A) => Promise<R>, ...args: A): R {
  const id = (load as unknown as { $$id?: string }).$$id ?? load.name;
  return useSuspenseQuery({ queryKey: [id, ...args], queryFn: async () => (await load(...args)) ?? null }).data as R;
}
