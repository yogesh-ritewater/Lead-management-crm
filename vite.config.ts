import path from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const SRC = path.resolve(import.meta.dirname, "src");
const isServerModule = (code: string) => /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*["']use server["']/.test(code);

/**
 * "use server" files never reach the browser: each one is replaced by stubs that call it over HTTP
 * (src/router/rpc.ts → server/index.ts). Server-only code (database, Google Sheet) imported by a page
 * by mistake stops the build with the importer's name, instead of shipping it to the browser.
 */
function serverFunctions(): Plugin {
  return {
    name: "server-functions",
    enforce: "pre",
    transform(code, id) {
      const file = id.split("?")[0];
      if (!file.startsWith(SRC.split(path.sep).join("/")) && !file.startsWith(SRC)) return;
      if (!/\.tsx?$/.test(file) || !isServerModule(code)) return;
      const rel = path.relative(SRC, file).split(path.sep).join("/");
      const names = [...code.matchAll(/export\s+(?:async\s+function\s*\*?|function\s*\*?|const|let)\s+([A-Za-z_$][\w$]*)/g)].map((m) => m[1]);
      return {
        code:
          `import { createServerReference } from "@/router/rpc";\n` +
          names.map((n) => `export const ${n} = createServerReference(${JSON.stringify(`${rel}#${n}`)});`).join("\n"),
        map: null,
      };
    },
    resolveId(source, importer, opts) {
      if ((opts as { scan?: boolean } | undefined)?.scan) return; // the dependency pre-scan reads files before transform
      if (!importer || !importer.includes("/src/") && !importer.includes("\\src\\")) return;
      if (/^(pg|drizzle-orm\/node-postgres|exceljs|node:)/.test(source) || source === "@/db")
        this.error(`${importer} imports server-only "${source}" into the browser app. Move that code into a "use server" loader.`);
    },
  };
}

export default defineConfig({
  plugins: [serverFunctions(), react(), tailwindcss()],
  resolve: { alias: { "@": SRC } },
  server: {
    port: 3200,
    host: true,
    proxy: { "/api": "http://127.0.0.1:3201" },
  },
  build: { outDir: "dist", sourcemap: true },
});
