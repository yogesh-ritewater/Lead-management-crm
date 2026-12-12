// Per-request context for the API server. Replaces what Next.js gave the server code:
// cookies(), React's per-request cache(), redirect(), notFound() and revalidatePath().
import { AsyncLocalStorage } from "node:async_hooks";

type Ctx = { cookies: Map<string, string>; setCookies: string[]; memo: Map<unknown, unknown> };
const als = new AsyncLocalStorage<Ctx>();

/** Runs `fn` with the request's cookies available to cookies() and a fresh cache() memo. */
export function withRequest<T>(cookieHeader: string | null | undefined, fn: () => Promise<T>) {
  const cookies = new Map<string, string>();
  for (const part of (cookieHeader ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) cookies.set(part.slice(0, i).trim(), decodeURIComponent(part.slice(i + 1).trim()));
  }
  const ctx: Ctx = { cookies, setCookies: [], memo: new Map() };
  return als.run(ctx, async () => ({ result: await fn(), setCookies: ctx.setCookies }));
}

type CookieOpts = { path?: string; maxAge?: number; sameSite?: "lax" | "strict" | "none"; httpOnly?: boolean; secure?: boolean };

/** Same shape as next/headers cookies(). Throws outside a request (scripts), like Next.js does. */
export async function cookies() {
  const ctx = als.getStore();
  if (!ctx) throw new Error("cookies() called outside a request");
  return {
    get: (name: string) => (ctx.cookies.has(name) ? { name, value: ctx.cookies.get(name)! } : undefined),
    set(name: string, value: string, o: CookieOpts = {}) {
      ctx.cookies.set(name, value);
      const sameSite = o.sameSite ? o.sameSite[0].toUpperCase() + o.sameSite.slice(1) : undefined;
      ctx.setCookies.push(
        [
          `${name}=${encodeURIComponent(value)}`,
          `Path=${o.path ?? "/"}`,
          o.maxAge !== undefined && `Max-Age=${o.maxAge}`,
          sameSite && `SameSite=${sameSite}`,
          o.httpOnly && "HttpOnly",
          (o.secure ?? process.env.NODE_ENV === "production") && "Secure",
        ]
          .filter(Boolean)
          .join("; "),
      );
    },
    delete(name: string) {
      ctx.cookies.delete(name);
      ctx.setCookies.push(`${name}=; Path=/; Max-Age=0`);
    },
  };
}

/** Like React's cache(): the result is kept for the rest of the request (outside a request: not kept). */
export function cache<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  return (...args: A) => {
    const ctx = als.getStore();
    if (!ctx) return fn(...args);
    let byFn = ctx.memo.get(fn) as Map<string, R> | undefined;
    if (!byFn) ctx.memo.set(fn, (byFn = new Map()));
    const key = JSON.stringify(args);
    if (!byFn.has(key)) byFn.set(key, fn(...args));
    return byFn.get(key)!;
  };
}

/** Thrown by redirect(); the API answers with the URL and the browser goes there. */
export class RedirectSignal extends Error {
  constructor(public url: string) {
    super(`Redirect to ${url}`);
  }
}
export class NotFoundSignal extends Error {
  constructor() {
    super("Not found");
  }
}
export function redirect(url: string): never {
  throw new RedirectSignal(url);
}
export function notFound(): never {
  throw new NotFoundSignal();
}
/** No-op: after any save the browser refetches the data on screen (see src/router/rpc.ts). */
export function revalidatePath(_path: string, _type?: "layout" | "page") {}
