// Calls a server function ("use server" file) over HTTP: POST /api/rpc/<file>#<export>.
// The Vite plugin in vite.config.ts swaps every "use server" module in the browser build for stubs
// made by createServerReference(), so components call server functions as if they were local.
import superjson from "superjson";
import { queryClient, navigateTo } from "./client";

export class NotFoundError extends Error {
  constructor() {
    super("Not found");
  }
}

/** Server functions whose name starts with these only read, so calling them doesn't refresh the page data. */
const READ_ONLY = /^(load|ping)/;

/** How many server calls are in flight: the top loading bar (src/components/top-progress.tsx) shows while > 0. */
let inFlight = 0;
const listeners = new Set<() => void>();
const changed = (d: number) => {
  inFlight += d;
  for (const l of listeners) l();
};
export const busy = {
  subscribe: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)),
  count: () => inFlight,
};

/** Background loads (a page fetched ahead) don't show the bar: see quietly(). */
let quiet = 0;
export function quietly<T>(fn: () => Promise<T>): Promise<T> {
  quiet++;
  try {
    return fn(); // the server call starts in this same tick, so it sees quiet > 0
  } finally {
    quiet--;
  }
}

async function callServer(id: string, args: unknown[]): Promise<unknown> {
  if (quiet) return callServerNow(id, args);
  changed(1);
  try {
    return await callServerNow(id, args);
  } finally {
    changed(-1);
  }
}

async function callServerNow(id: string, args: unknown[]): Promise<unknown> {
  let body: BodyInit;
  const headers: Record<string, string> = {};
  if (args.some((a) => a instanceof FormData)) {
    const fd = new FormData();
    args.forEach((a, i) => {
      if (a instanceof FormData) for (const [k, v] of a) fd.append(`${i}:${k}`, v);
    });
    fd.set("__args", superjson.stringify(args.map((a, i) => (a instanceof FormData ? { __formData: i } : a))));
    body = fd;
  } else {
    body = superjson.stringify(args);
    headers["content-type"] = "application/json";
  }
  const send = () =>
    fetch(`/api/rpc/${encodeURIComponent(id)}`, { method: "POST", body, headers, credentials: "same-origin" }).catch(() => null);
  let res = await send();
  // The API is (re)starting or the connection dropped: try again for up to ~20 s instead of showing an error.
  for (let i = 0; i < 20 && (!res || (res.status >= 502 && res.status <= 504)); i++) {
    await new Promise((r) => setTimeout(r, 1000));
    res = await send();
  }
  if (!res) throw new Error("Can't reach the server. Check the connection and try again.");
  const text = await res.text();
  let out: { ok?: unknown; redirect?: string; notFound?: boolean; error?: string };
  try {
    out = superjson.parse(text);
  } catch {
    throw new Error(`Server error (${res.status})`);
  }
  const writes = !READ_ONLY.test(id.split("#")[1] ?? "");
  if (out.redirect) {
    // Mark every page's data out of date without reloading the page being left: the page we go to fetches its
    // data on opening (or shows the copy loaded ahead and refreshes it), so moving on doesn't wait for extra loads.
    if (writes) {
      void queryClient.invalidateQueries({ refetchType: "none" });
      // Loads that got "go to the login page" instead of data are kept as null: drop them, so after signing in
      // the pages load their data instead of showing that null (the header crashed on it).
      queryClient.removeQueries({ predicate: (q) => q.state.data === null });
    }
    // The page goes to the new address. The call then returns undefined: it must finish, because React holds a
    // page change started inside an action until that action is done (a call that never returns would freeze it).
    navigateTo(out.redirect);
    // Then reload what is on screen: the page gone to, or the same page when the save comes back to it
    // (e.g. Save districts → /assign/districts?saved=1), which would otherwise keep showing the old data.
    if (writes) setTimeout(() => void queryClient.refetchQueries({ type: "active", stale: true }), 0);
    return undefined;
  }
  if (out.notFound) throw new NotFoundError();
  if (out.error !== undefined) throw new Error(out.error);
  if (writes) void queryClient.invalidateQueries();
  return out.ok;
}

export function createServerReference(id: string) {
  const fn = (...args: unknown[]) => callServer(id, args);
  (fn as unknown as { $$id: string }).$$id = id;
  return fn;
}
