# Rite Solar Lead CRM

Vite + React 19 single-page app (React Router, TanStack Query, Tailwind) · Hono API server · PostgreSQL 17 · Drizzle ORM.
The product rules are in `../Rite Solar Lead CRM — Product & Build Specification v2.docx`, and the click-through prototype is `../Rite_Solar_Lead_CRM_Prototype_v2.html`.

## First-time setup

Needs Node 20+ and Docker Desktop.

```bash
cp .env.example .env     # local database URL; then set AUTH_SECRET (any long random string)
npm install
npm run db:up            # starts PostgreSQL in Docker on 127.0.0.1:5434
npm run db:migrate       # creates the 11 tables
npm run db:seed          # 7 users, 36 districts, dropdown lists, 200 made-up leads
                         # every seeded user signs in with SEED_PASSWORD from .env
npm run db:seed:demo     # optional: 3,000 unassigned leads + a realistic day for each telecaller
npm run dev              # http://localhost:3200 (Vite) + API on 3201
# Production: npm run build && npm start   → one server on PORT (default 3200) serving dist/ and /api
```

## How the app works

The browser app (Vite, `src/main.tsx`, routes in `src/routes.tsx`) loads once; moving between screens only fetches data.
The API server (`server/index.ts`, Hono) runs the server code. In production it also serves the built app from `dist/`.

| Piece | Where |
|---|---|
| A screen | `src/pages/<screen>/index.tsx`: a React component that gets its data with `useServerData(loadX, args)`; addresses are listed in `src/routes.tsx` |
| A screen's data | `data.ts` beside it: starts with `"use server"`, exports `load…()` functions (login check, queries) |
| Saving (actions) | `actions.ts` files starting with `"use server"`. In the browser, the Vite plugin in `vite.config.ts` turns each export into a call to `POST /api/rpc/<file>#<name>` |
| Excel downloads | `server/downloads/*.ts`, registered in `server/index.ts` (e.g. `/api/queue/export`) |
| Login | `src/auth.ts`: signed `session` cookie, 12 hours |
| `redirect`, `notFound`, `cookies` on the server | `src/server/request.ts` |
| Shared page frames (top bar, lead page) | `src/layouts/` |
| Links and navigation in the browser | `src/router/index.tsx` (`Link`, `useRouter`, `useSearchObject`, `useParams`) |

- Page data is kept for 60 s, so going back to a screen is instant. Any server call whose name doesn't start with `load` or `ping` refreshes the data on screen afterwards.
- Never import `@/db`, `drizzle-orm`, `@/lib/dal`, `@/lib/state` or a `lib/**/service.ts` into a page or component (`import type` is fine). The build stops with the file's name if that happens.
- Loaders can return Dates, Maps and Sets (sent with superjson).

## Deploying

**Vercel** (`vercel.json`): the build command `npm run build:vercel` builds the SPA and writes Vercel's output in `.vercel/output`.
Vercel serves the SPA as static files and sends every address that isn't a file to `index.html`.
`/api/*` runs in one Node function (`server/vercel.ts`) in Tokyo (`hnd1`), next to the database.
Set `DATABASE_URL`, `AUTH_SECRET` and `CRON_SECRET` (and the `GOOGLE_*` values for Sheet sync) in the Vercel project's environment variables.

**Own server**: `npm run build && npm start` runs one Node server on `PORT` (default 3200) with the SPA and `/api`.

## Database commands

| Command | What it does |
|---|---|
| `npm run db:generate` | After editing `src/db/schema.ts`, writes a new SQL migration into `drizzle/` |
| `npm run db:migrate` | Applies pending migrations |
| `npm run db:seed` | Adds sample data. Safe to re-run. |
| `npm run db:studio` | Opens Drizzle Studio to browse the data |

## Login

Email and password, passwords stored as bcrypt hashes in `users.password_hash`, and a signed session cookie that lasts 12 hours. Seeded logins are `vinay@` (admin), `aniket@` (manager), `naina@`, `shivani@`, `pallavi@`, `anushree@` and `bharti@ritewater.in`.

- `src/auth.ts`: sign in (checks the user is active and the password matches), sign out, read the session cookie
- `src/lib/dal.ts`: `requireUser("manager", "admin")` returns the signed-in user or redirects (to `/login` when not signed in). Every page loader and server action must call it.

## Screens (week 3)

| Screen | Who | What |
|---|---|---|
| `/assign` Assign today | Manager, Admin | One row per telecaller. New leads to give = target − callbacks and leads still in the list (− calls already made). Leads go by district: each telecaller's districts (`/assign/districts`) first, the rest shared equally. Daily target, ↩ take back uncalled new leads, one Assign button that shows the list before giving it out. |
| `/leads/unassigned` | Manager, Admin | Last 1,000 / All tabs, source and district filters, 100 a page. View only. |
| `/queue` My queue | Telecaller | Target card, tabs (Today's calls, Switched off, Call again, Appointment & interested, Lost, Marked as done). |
| `/import` | Manager, Admin | Lead file upload with preview |

`/` sends telecallers to `/queue` and everyone else to `/assign`. "Today" is the IST calendar day, and Sundays are skipped as working days (`src/lib/day.ts`).

Assignment is safe when two people click at once: leads are picked with `FOR UPDATE SKIP LOCKED` and only updated while still unassigned. Check it with `npx tsx scripts/dev/race-test.ts`.

## Lead page and calls (week 4)

- `/leads/<id>` opens from the queue or the Unassigned list. Telecallers see only their own leads.
- Every saved call needs an outcome. Some outcomes need more:
  - Call back later and Interested need a next call date.
  - Appointment booked needs a date, time slot, address and segment.
  - Not interested and Not eligible need a reason.
- No answer, Busy and Switched off set the next call automatically: the next working day, or 3 working days later from the 4th attempt.
- When the lead has an appointment, the form becomes "Confirm tomorrow's appointment": Confirmed, Rescheduled or Cancelled.
- Save marks the lead as done and opens the next lead in the queue (there is no separate Mark as done button).
- Managers and admins can change a lead's owner and reopen a closed lead (it goes back to Unassigned).

## Appointments and batches (week 5)

- **Appointments** (manager and admin) has four tabs: To export, Upcoming, Changed after export and Export files.
- **Export for SolarOps** puts every booked appointment not yet exported into one CSV (spec §7D), marks them Exported, and moves their leads to "Exported to SolarOps". Each appointment goes into exactly one export, even when two people click at once. Check it with `npx tsx scripts/dev/export-race-test.ts`.
- **Export files** lets you download any earlier export again (the re-export for corrections).
- The day-before confirmation call still works after export. A reschedule or cancellation after export shows under **Changed after export** until someone clicks "Updated in SolarOps".
- **Batches** records each calling batch: platform, district, date sent and the batch file (spec §7B). Its numbers are stored in `batch_contacts`.
  - Leads whose mobile is in a batch are linked to it, both when the batch is saved and when leads are imported later.
  - Each batch shows its leads, conversion % and appointments.
  - A batch's page records the platform reports received for it.
- **Contacts by district** shows contacts used so far. The admin enters each district's master contacts, and the remaining count follows.
- Missed-caller lists are imported on **Import leads** (source "Missed inbound call"; they go to Unassigned).

## Dashboard, admin and migration (week 6)

- **Dashboard** (manager and admin) covers spec §4.7. Every number comes straight from the database:
  - today's figures;
  - overdue callbacks by age;
  - the backlog and how long it will take;
  - the funnel;
  - the telecaller table;
  - calls against target for the last 5 working days, with the reason each telecaller gave;
  - a breakdown by source, district or batch.
- Telecallers who are below target can type a reason on **My queue**.
- **Users** and **Lists** (admin only): add users, switch accounts off, set passwords, and edit the dropdown lists. A switched-off account is stopped at once, even mid-session.
- **Sheet migration**: `npm run migrate:sheet -- <download.xlsx|.csv|.json> [--dry-run] [--today YYYY-MM-DD]` (spec §10). It prints the two switch-over checks and writes reports to `migration-output/`, which is gitignored because it holds customer data.
- Guides: [docs/ADMIN_GUIDE.md](docs/ADMIN_GUIDE.md) and [docs/TELECALLER_GUIDE.md](docs/TELECALLER_GUIDE.md).
- Dev check: `npx tsx scripts/dev/queue-speed.ts` times each telecaller's queue.

## Master sheet from raw exports

`/master-sheet` (manager and admin) turns the day's raw exports into rows in the RS Maha Leads columns A:M. Several files can go in at once. Each file is recognised by its header row (`src/lib/master-sheet/sources.ts`):

| Export | Which rows become leads | Source |
|---|---|---|
| VocalLabs call analytics (`call_id`, `phone_from`, `prospect_name`) | every caller except `user_interest` = false; WARM when true, "check" when not recorded | Inbound |
| Raya campaign (`contact_phone`, `conversation_completed`) | positive sentiment, conversation completed, WhatsApp sent or a callback; only unanswered calls and calls with none of these are left out; district from the file name; units and bill from the calling batch | Raya |
| WhatsApp chat export (`Consumer Mobile Number`, `Chats / Messages`) | every chat; name, form number and city read from the chat | MetaAdvt (form fill) or Whatsapp |
| Any other file with a phone column (Website, FE, Meta form download, a master sheet) | every row; columns found by their usual names | the file's source column, else its file name, else the source picked on the page |

The lead rules follow the user's rule: never leave out a positive lead, even if a few negative ones get in. A CSV that was opened and saved in Excel has its phone numbers rounded (9.19E+11), and the page then tells you to download the file again. The same number in several files becomes one row. Numbers already in the CRM are listed apart and left out of the file. **Download master sheet** gives the .xlsx: its rows can be pasted under the Google Sheet's last row, and the file imports on Import leads as it is. **Import new leads** does that import directly. Check it from the command line with `npx tsx scripts/dev/master-sheet-check.ts <files…>` (writes `migration-output/master-sheet-check.xlsx`; nothing is saved).

## Google Sheet sync

After every import (Import leads or Master sheet), the batch's new leads are added under the last row of "RS Maha Leads", columns A:M (`src/lib/gsheet/`). The sheet keeps holding every lead.
- Numbers already in the sheet's MOBILE column are not added again, so a retry never doubles a row.
- A batch is claimed before writing (`imports.sheet_sync_started_at`), so two clicks can't append it twice. When the sync is done, `imports.sheet_synced_at` and `sheet_rows` (e.g. "rows 22301–22530") are set, and each lead gets a history note with its row.
- If Google refuses or is down, the leads stay saved. Recent imports on Import leads then shows the reason and an **Add to sheet** button.
- Values are written as text (RAW), so a date like "04-12-2026" is not turned into a US date.

**Setup (once):**
1. In Google Cloud, create a service account and download its JSON key. Turn on the Google Sheets API for the project.
2. Share the RC Lead Tracker sheet with the service account's e-mail as an **Editor**.
3. In `.env`, set `GOOGLE_SERVICE_ACCOUNT_EMAIL` and `GOOGLE_PRIVATE_KEY` (in quotes, keeping the `\n` escapes). `GOOGLE_SHEET_ID` and `GOOGLE_SHEET_TAB` are already filled in `.env.example`.

**Calling data into existing rows:** `npm run sheet:calls` (dry run, writes nothing) lists every cell it would change. Add `-- --apply` to write them, and `--since YYYY-MM-DD` for only leads called from that day. For each lead called in the CRM it sets N Date of Calling, O Telecaller Name, P Pipeline Stage and U Followup Date, and appends one line per call to V Telecaller Remarks. The row is found by the mobile number in column I at that moment. A number on several rows, or not in the sheet, is skipped and listed. Remarks are never replaced, a later stage set by the field team (Survey Done and so on) is kept, and running it again changes nothing. A report goes to `migration-output/`. Test: `npx tsx scripts/dev/sheet-calls-test.ts` (fake Google API).

**Calling updates from the sheet into the CRM** (no Google setup needed): the telecallers also work in the sheet. Download "RS Maha Leads" as .xlsx (File → Download → Microsoft Excel) and upload it on **Import leads → Calling updates from the sheet**: **Check the sheet** lists the changes, **Bring in** saves them (`src/lib/gsheet/fetch.ts`). From the command line: `npm run sheet:fetch -- <download.xlsx>` (dry run; add `--apply` to write; without a file it reads the live sheet through the Google settings below).
- Each row is matched to its lead by sheet row (checked against the mobile), else by mobile.
- Changed rows update the lead in place: N date of calling, O telecaller (owner), P stage (status, same mapping as the migration), Q segment, R/S/T visit date (appointment), U follow-up (next call) and V remarks, plus one history note with the row as it now reads. Rows the CRM doesn't have become new leads.
- The sheet's call also sets the lead's last outcome (`sheetOutcome` in `src/lib/gsheet/rows.ts`: stage first, then the remark, e.g. "Assigned" + "switch off" → Switched off, "Lost" + "not eligible" → Not eligible), so My queue shows it in the right tab. A row with only a date and a name has no outcome and shows under Marked as done only.
- A lead with a CRM call on or after the sheet's date of calling keeps the CRM's status, owner, next call and appointment, and is listed as "kept the CRM's newer call".
- Remarks, follow-up and telecaller changes are told apart by the earlier history notes, so a second run changes nothing. Against the 07-12-2026 16:53 download it finds 0 changes in 22,484 rows.
- Test: `npx tsx scripts/dev/sheet-fetch-test.ts <download.xlsx>` against a copy of the database (DATABASE_URL must contain "test").

Without these settings the sync is off and imports work as before. Test the logic against a fake Google API with `npx tsx scripts/dev/sheet-sync-test.ts <importId>`. It leaves the database as it was.

## Nightly job

`npm run job:nightly` (optionally `-- YYYY-MM-DD`; the default is yesterday):
- closes In progress leads as Unreachable after 6 or more unanswered calls spread over 7 or more days;
- writes one `daily_stats` row per telecaller for that day, recounted from the calls.

The same job runs at `GET /api/cron/nightly` with the header `Authorization: Bearer <CRON_SECRET>` (set `CRON_SECRET` in `.env`). Schedule one of them after midnight IST.

## Layout

- `src/db/schema.ts` defines all tables (spec §6). Enforced in the database:
  - mobile number is unique and must be 10 digits
  - every open lead must have a next call date
- `src/db/index.ts` is the shared Drizzle client. It runs on the server only: import it from `"use server"` files (loaders, actions) and `server/`, never from a page or component.
- `drizzle/` holds generated SQL migrations. Commit them.
- `scripts/seed.ts` loads development seed data.
- `src/lib/calls/rules.ts` holds the outcome rules; `src/lib/calls/service.ts` saves calls; `src/lib/jobs/nightly.ts` is the nightly job; `src/lib/appointments/service.ts` and `src/lib/batches/service.ts` hold week 5.

## Still to decide (spec §12)
- Whether to add company Microsoft/Google login
- Where nightly jobs run
- Where PostgreSQL is hosted in production (managed service in Mumbai, or a company server)
