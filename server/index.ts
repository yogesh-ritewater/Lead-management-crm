// API server: runs the app's server code (the "use server" functions and the Excel downloads)
// and, in production, serves the built browser app from dist/.
import { readdirSync, readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono, type Context } from "hono";
import superjson from "superjson";
import { NotFoundSignal, RedirectSignal, withRequest } from "../src/server/request";
import { appointmentExport } from "./downloads/appointment-export";
import { importTemplate } from "./downloads/import-template";
import { leadsExport } from "./downloads/leads-export";
import { masterSheetDownload } from "./downloads/master-sheet";
import { queueExport } from "./downloads/queue-export";
import { sheetDownload } from "./downloads/sheet-download";
import { cronNightly } from "./routes/cron-nightly";

const ROOT = path.resolve(import.meta.dirname, "..");
const SRC = path.join(ROOT, "src");
const isProd = process.env.NODE_ENV === "production";

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    return d.isDirectory() ? walk(p) : /\.tsx?$/.test(d.name) ? [p] : [];
  });
}
const rel = (file: string) => path.relative(SRC, file).split(path.sep).join("/");
/** Same test as the Vite plugin: the file's first statement is "use server". */
export const isServerModule = (code: string) => /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*["']use server["']/.test(code);

const files = walk(SRC);
const serverModules = new Map<string, Record<string, unknown>>();
for (const f of files) {
  if (isServerModule(readFileSync(f, "utf8"))) serverModules.set(rel(f), await import(pathToFileURL(f).href));
}

const app = new Hono();

/** Runs `fn` inside the request context and copies any cookies it set onto the response. */
async function inRequest(c: Context, fn: () => Promise<Response>) {
  const { result, setCookies } = await withRequest(c.req.header("cookie"), fn);
  for (const sc of setCookies) result.headers.append("set-cookie", sc);
  return result;
}

const json = (body: unknown, status = 200) =>
  new Response(superjson.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

// Server functions: POST /api/rpc/<src-relative file>#<export name>
app.post("/api/rpc/:id", (c) =>
  inRequest(c, async () => {
    const id = decodeURIComponent(c.req.param("id"));
    const [file, name] = id.split("#");
    const fn = serverModules.get(file)?.[name];
    if (typeof fn !== "function") return json({ error: `Unknown server function ${id}` }, 404);

    let args: unknown[];
    if ((c.req.header("content-type") ?? "").includes("multipart/form-data")) {
      const fd = await c.req.raw.formData();
      args = superjson.parse(String(fd.get("__args")));
      args = args.map((a) => {
        if (!a || typeof a !== "object" || !("__formData" in a)) return a;
        const i = (a as { __formData: number }).__formData;
        const out = new FormData();
        for (const [k, v] of fd) if (k.startsWith(`${i}:`)) out.append(k.slice(String(i).length + 1), v);
        return out;
      });
    } else args = superjson.parse(await c.req.text());

    try {
      return json({ ok: await (fn as (...a: unknown[]) => unknown)(...args) });
    } catch (e) {
      if (e instanceof RedirectSignal) return json({ redirect: e.url });
      if (e instanceof NotFoundSignal) return json({ notFound: true });
      console.error(`[rpc ${id}]`, e);
      return json({ error: e instanceof Error ? e.message : String(e) }, 500);
    }
  }),
);

// Excel downloads and the nightly job: plain handlers, each at a fixed address.
type Handler = (req: Request, params: Record<string, string>) => Promise<Response>;
const routes: [method: "GET" | "POST", path: string, handler: Handler][] = [
  ["GET", "/api/appointments/export/:id", appointmentExport],
  ["GET", "/api/import/template", importTemplate],
  ["GET", "/api/leads/unassigned/export", leadsExport],
  ["GET", "/api/leads/unassigned/sheet-download", sheetDownload],
  ["POST", "/api/master-sheet/download", masterSheetDownload],
  ["GET", "/api/queue/export", queueExport],
  ["GET", "/api/cron/nightly", cronNightly],
];
for (const [method, route, handler] of routes) {
  app.on(method, route, (c) =>
    inRequest(c, async () => {
      try {
        return await handler(c.req.raw, c.req.param());
      } catch (e) {
        if (e instanceof RedirectSignal) return c.redirect(e.url);
        if (e instanceof NotFoundSignal) return c.text("Not found", 404);
        throw e;
      }
    }),
  );
}

app.all("/api/*", (c) => c.text("Not found", 404));

if (isProd) {
  const dist = path.join(ROOT, "dist");
  if (!existsSync(dist)) throw new Error("dist/ is missing: run npm run build first");
  const index = readFileSync(path.join(dist, "index.html"), "utf8");
  app.use("/*", serveStatic({ root: path.relative(process.cwd(), dist) }));
  app.get("*", (c) => c.html(index)); // every other address is a page of the app
}

// Dev: the API sits behind Vite (port 3200) on API_PORT; production: one server on PORT.
const port = Number(isProd ? (process.env.PORT ?? 3200) : (process.env.API_PORT ?? 3201));
serve({ fetch: app.fetch, port, hostname: "0.0.0.0" }, () =>
  console.log(`API ready on http://localhost:${port} (${serverModules.size} server modules)`),
);
