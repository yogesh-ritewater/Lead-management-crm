// npm run job:nightly [-- YYYY-MM-DD]  — closes unreachable leads and finalises that day's stats (default: yesterday IST).
import "dotenv/config";
import { runNightly } from "@/lib/jobs/nightly";
import { db } from "@/db";

const day = process.argv[2];
runNightly(day || undefined)
  .then((r) => console.log(JSON.stringify(r)))
  .finally(() => db.$client.end());
