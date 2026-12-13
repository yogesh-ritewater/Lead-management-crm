// Builds the app for Vercel in its Build Output format (.vercel/output):
//   static/        the SPA from `vite build` (dist/)
//   functions/api  one Node function running the API (server/vercel.ts, bundled)
//   config.json    /api/* → the function; files as they are; every other address → index.html (the SPA)
// Run by `npm run build:vercel`, which vercel.json sets as the build command.
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { build } from "esbuild";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT = path.join(ROOT, ".vercel", "output");

rmSync(OUT, { recursive: true, force: true });
cpSync(path.join(ROOT, "dist"), path.join(OUT, "static"), { recursive: true });

const fn = path.join(OUT, "functions", "api.func");
mkdirSync(fn, { recursive: true });
await build({
  entryPoints: [path.join(ROOT, "server", "vercel.ts")],
  outfile: path.join(fn, "index.js"),
  bundle: true,
  platform: "node",
  target: "node22",
  format: "cjs",
  alias: { "@": path.join(ROOT, "src") },
  external: ["pg-native"],
  logLevel: "warning",
});
// The bundle is CommonJS; the project's package.json says "type": "module", so mark this folder as CommonJS.
writeFileSync(path.join(fn, "package.json"), JSON.stringify({ type: "commonjs" }));
writeFileSync(
  path.join(fn, ".vc-config.json"),
  JSON.stringify(
    // Node 22 (Vercel no longer runs Node 20 functions); Tokyo, next to the database.
    { runtime: "nodejs22.x", handler: "index.js", launcherType: "Nodejs", shouldAddHelpers: false, maxDuration: 60, regions: ["hnd1"] },
    null,
    2,
  ),
);

writeFileSync(
  path.join(OUT, "config.json"),
  JSON.stringify(
    {
      version: 3,
      routes: [
        { src: "^/api/(.*)$", dest: "/api" },
        { handle: "filesystem" },
        { src: "^/(.*)$", dest: "/index.html" },
      ],
    },
    null,
    2,
  ),
);
console.log("Vercel output ready in .vercel/output");
