// Vercel function: every /api/* request comes here (see scripts/build-vercel.ts).
import { getRequestListener } from "@hono/node-server";
import { app } from "./app";

export default getRequestListener(app.fetch);
