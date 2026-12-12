// Runs the app on one Node server: the API (server/app.ts) and, in production, the built SPA from dist/.
// (On Vercel, server/vercel.ts runs the API and Vercel serves the SPA; see scripts/build-vercel.ts.)
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { app } from "./app";

const ROOT = path.resolve(import.meta.dirname, "..");
const isProd = process.env.NODE_ENV === "production";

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
  console.log(`API ready on http://localhost:${port}`),
);
