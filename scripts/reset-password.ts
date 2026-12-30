// Sets a new password for ONE user on the live CRM. Run it yourself: the password is typed hidden and never shown or
// saved; only its scrambled form (bcrypt, as the app stores it) goes to the database.
//   npx tsx --env-file=.env.vercel scripts/reset-password.ts someone@company.in
// Add --check to only look up the account, changing nothing.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";
import pg from "pg";

const email = (process.argv[2] ?? "").trim().toLowerCase();
const checkOnly = process.argv.includes("--check");

function ask(label: string): Promise<string> {
  return new Promise((resolve) => {
    process.stdout.write(label);
    const stdin = process.stdin;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    let typed = "";
    const onData = (chunk: string) => {
      for (const c of chunk) {
        if (c === "\u0003") {
          stdin.setRawMode(false);
          console.log("\nStopped. Nothing was changed.");
          process.exit(1);
        } else if (c === "\r" || c === "\n") {
          stdin.off("data", onData);
          stdin.setRawMode(false);
          stdin.pause();
          process.stdout.write("\n");
          return resolve(typed);
        } else if (c === "\u007f" || c === "\b") {
          if (typed) process.stdout.write("\b \b");
          typed = typed.slice(0, -1);
        } else if (c >= " ") {
          typed += c;
          process.stdout.write("*");
        }
      }
    };
    stdin.on("data", onData);
  });
}

const stop = (msg: string) => {
  console.log(msg);
  process.exit(1);
};

if (!email || !process.env.DATABASE_URL) stop("Give the user's email, and run it with --env-file=.env.vercel. Nothing was changed.");
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const { rows } = await db.query("select id, name, email, role, is_active, password_hash from users where lower(email) = $1", [email]);
if (rows.length !== 1) stop(`No single account with ${email}. Nothing was changed.`);
const u = rows[0];
console.log(`Account: ${u.name} · ${u.email} · ${u.role} · ${u.is_active ? "active" : "SWITCHED OFF"}`);
if (checkOnly) process.exit(0);
if (!process.stdin.isTTY) stop("Run this in a terminal window. Nothing was changed.");

const first = await ask("New password (at least 8 characters): ");
if (first.length < 8) stop("Too short: at least 8 characters. Nothing was changed.");
if ((await ask("Type it again: ")) !== first) stop("The two did not match. Nothing was changed.");

// The old scrambled password is kept on this PC, so the change can be undone.
const dir = path.resolve(import.meta.dirname, "../../backups");
mkdirSync(dir, { recursive: true });
const file = path.join(dir, `password_before_reset_user${u.id}_${Date.now()}.json`);
writeFileSync(file, JSON.stringify({ id: u.id, password_hash: u.password_hash }));

const r = await db.query("update users set password_hash = $1 where id = $2 and lower(email) = $3", [await bcrypt.hash(first, 10), u.id, email]);
console.log(r.rowCount === 1 ? "Done. Sign in to the CRM with the new password." : "Nothing was changed.");
await db.end();
