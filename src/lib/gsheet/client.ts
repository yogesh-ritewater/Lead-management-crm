// Minimal Google Sheets client for the RS Maha Leads sync. It uses a Google Cloud service account
// (no extra packages): the sheet must be shared with the service account's e-mail as an Editor.
//
//   GOOGLE_SERVICE_ACCOUNT_FILE   path to the account's downloaded JSON key (easiest), or instead:
//   GOOGLE_SERVICE_ACCOUNT_EMAIL  e.g. lead-crm@rite-solar.iam.gserviceaccount.com
//   GOOGLE_PRIVATE_KEY            the "private_key" from the account's JSON key (keep the \n escapes)
//   GOOGLE_SHEET_ID               the RC Lead Tracker spreadsheet id
//   GOOGLE_SHEET_TAB              default "RS Maha Leads"
import "server-only";
import { createSign } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

export class SheetError extends Error {}

export type SheetConfig = { email: string; key: string; sheetId: string; tab: string };

/**
 * client_email and private_key from the JSON key file named by GOOGLE_SERVICE_ACCOUNT_FILE, if any.
 * A missing or broken file means "not set up" (pages keep working); sheetSetupProblem() says why.
 */
function keyFile(): { email?: string; key?: string; problem?: string } {
  const file = process.env.GOOGLE_SERVICE_ACCOUNT_FILE?.trim();
  if (!file) return {};
  try {
    const j = JSON.parse(readFileSync(path.resolve(file), "utf8")) as { client_email?: string; private_key?: string };
    return { email: j.client_email, key: j.private_key };
  } catch (e) {
    const missing = (e as NodeJS.ErrnoException).code === "ENOENT";
    return { problem: `GOOGLE_SERVICE_ACCOUNT_FILE ${missing ? "is not there" : "could not be read"}: ${path.resolve(file)}` };
  }
}

/** Why the sync is off, for scripts and error messages. */
export function sheetSetupProblem(): string {
  return keyFile().problem ?? "Google Sheet sync is not set up: save the key at GOOGLE_SERVICE_ACCOUNT_FILE (see .env.example).";
}

/** The sync settings from .env, or null when the sync is not set up. */
export function sheetConfig(): SheetConfig | null {
  const fromFile = keyFile();
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim() || fromFile.email;
  const key = process.env.GOOGLE_PRIVATE_KEY?.replace(/\\n/g, "\n").trim() || fromFile.key;
  const sheetId = process.env.GOOGLE_SHEET_ID?.trim();
  if (!email || !key || !sheetId) return null;
  return { email, key, sheetId, tab: process.env.GOOGLE_SHEET_TAB?.trim() || "RS Maha Leads" };
}

const b64url = (v: string | Buffer) => Buffer.from(v).toString("base64url");

let cached: { token: string; until: number; email: string } | null = null;

/** OAuth access token for the service account (cached until a minute before it expires). */
async function accessToken(c: SheetConfig): Promise<string> {
  if (cached && cached.email === c.email && cached.until > Date.now()) return cached.token;
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(
    JSON.stringify({
      iss: c.email,
      scope: "https://www.googleapis.com/auth/spreadsheets",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    }),
  );
  let signature: string;
  try {
    signature = createSign("RSA-SHA256").update(`${head}.${claim}`).sign(c.key, "base64url");
  } catch {
    throw new SheetError("GOOGLE_PRIVATE_KEY could not be read. Copy private_key from the service account's JSON key.");
  }
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${claim}.${signature}` }),
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error_description?: string };
  if (!res.ok || !body.access_token) throw new SheetError(`Google sign-in failed: ${body.error_description ?? res.status}`);
  cached = { token: body.access_token, until: Date.now() + ((body.expires_in ?? 3600) - 60) * 1000, email: c.email };
  return body.access_token;
}

async function call<T>(c: SheetConfig, path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(c.sheetId)}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${await accessToken(c)}`, "Content-Type": "application/json", ...init?.headers },
  });
  const body = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!res.ok) {
    const msg = body.error?.message ?? String(res.status);
    if (res.status === 403) throw new SheetError(`Google Sheet refused access (${msg}). Share the sheet with ${c.email} as an Editor.`);
    if (res.status === 404) throw new SheetError(`Google Sheet not found (${msg}). Check GOOGLE_SHEET_ID.`);
    throw new SheetError(`Google Sheet error: ${msg}`);
  }
  return body;
}

const range = (c: SheetConfig, a1: string) => encodeURIComponent(`'${c.tab.replace(/'/g, "''")}'!${a1}`);

/** One column's values, top to bottom (e.g. "I:I"). */
export async function readColumn(c: SheetConfig, col: string): Promise<string[]> {
  const r = await call<{ values?: unknown[][] }>(c, `/values/${range(c, `${col}:${col}`)}?majorDimension=COLUMNS&valueRenderOption=FORMATTED_VALUE`);
  return (r.values?.[0] ?? []).map((v) => String(v ?? ""));
}

/**
 * Writes rows right under the last filled row of columns A:M (rows are inserted, nothing is overwritten).
 * Values go in as written (RAW), so "04-12-2026" stays text and is not turned into a US date.
 * Returns the first and last sheet row written.
 */
export async function appendRows(c: SheetConfig, rows: (string | number)[][]): Promise<{ first: number; last: number }> {
  const r = await call<{ updates?: { updatedRange?: string } }>(
    c,
    `/values/${range(c, "A:M")}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS&includeValuesInResponse=false`,
    { method: "POST", body: JSON.stringify({ majorDimension: "ROWS", values: rows }) },
  );
  const m = r.updates?.updatedRange?.match(/!A(\d+):[A-Z]+(\d+)$/);
  if (!m) throw new SheetError(`Rows were sent but Google did not say where they went (${r.updates?.updatedRange ?? "no range"}).`);
  return { first: Number(m[1]), last: Number(m[2]) };
}

/** Several whole columns in one request: { I: [...], P: [...] }, each top to bottom. */
export async function readColumns<K extends string>(c: SheetConfig, cols: K[]): Promise<Record<K, string[]>> {
  const q = cols.map((k) => `ranges=${range(c, `${k}:${k}`)}`).join("&");
  const r = await call<{ valueRanges?: { values?: unknown[][] }[] }>(
    c,
    `/values:batchGet?${q}&majorDimension=COLUMNS&valueRenderOption=FORMATTED_VALUE`,
  );
  const out = {} as Record<K, string[]>;
  cols.forEach((k, i) => (out[k] = (r.valueRanges?.[i]?.values?.[0] ?? []).map((v) => String(v ?? ""))));
  return out;
}

/** A block of rows as the sheet shows them (formatted text), e.g. "A:W". Short rows are not padded. */
export async function readRows(c: SheetConfig, a1: string): Promise<string[][]> {
  const r = await call<{ values?: unknown[][] }>(c, `/values/${range(c, a1)}?majorDimension=ROWS&valueRenderOption=FORMATTED_VALUE`);
  return (r.values ?? []).map((row) => row.map((v) => String(v ?? "")));
}

/** Writes single cells, e.g. [{ cell: "N1234", value: "07-12-2026" }], as written (RAW), in one request. */
export async function writeCells(c: SheetConfig, cells: { cell: string; value: string }[]): Promise<number> {
  if (!cells.length) return 0;
  const r = await call<{ totalUpdatedCells?: number }>(c, `/values:batchUpdate`, {
    method: "POST",
    body: JSON.stringify({
      valueInputOption: "RAW",
      data: cells.map((x) => ({ range: `'${c.tab.replace(/'/g, "''")}'!${x.cell}`, values: [[x.value]] })),
    }),
  });
  return r.totalUpdatedCells ?? 0;
}
