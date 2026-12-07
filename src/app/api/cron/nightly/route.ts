// Called by the server's scheduler once a night: curl -H "Authorization: Bearer $CRON_SECRET" .../api/cron/nightly
import { connection } from "next/server";
import { runNightly } from "@/lib/jobs/nightly";

export async function GET(req: Request) {
  await connection();
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`)
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  return Response.json(await runNightly());
}
