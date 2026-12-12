import { useLocation, useNavigate, useRouteError } from "react-router";
import { queryClient } from "@/router/client";
import { NotFoundError } from "@/router";

/** Shown when a page is missing (404) or its data failed to load. */
export function RouteError({ notFound }: { notFound?: boolean }) {
  const err = useRouteError();
  const navigate = useNavigate();
  const location = useLocation();
  if (notFound || err instanceof NotFoundError || (err as { status?: number } | null)?.status === 404)
    return (
      <main className="flex flex-1 items-center justify-center py-24 text-center">
        <title>404: This page could not be found.</title>
        <div className="flex items-center gap-5">
          <h1 className="border-r border-zinc-300 pr-5 text-2xl font-medium">404</h1>
          <h2 className="text-sm">This page could not be found.</h2>
        </div>
      </main>
    );
  return (
    <main className="mx-auto w-full max-w-xl px-6 py-20">
      <h1 className="text-xl font-semibold">Something went wrong</h1>
      <p className="mt-2 text-sm text-zinc-500">{err instanceof Error ? err.message : "The page could not be loaded."}</p>
      <button className="btn mt-6" // Try the page again inside the app: forget the failed data and show the same address again.
        onClick={() => {
          queryClient.resetQueries();
          navigate(location, { replace: true });
        }}>
        Try again
      </button>
    </main>
  );
}
