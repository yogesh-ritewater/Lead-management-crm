# Rite Solar Lead CRM

Next.js 16 (App Router, TypeScript, Tailwind) · PostgreSQL 17 · Drizzle ORM · Auth.js v5.
The product rules are in `../Rite Solar Lead CRM — Product & Build Specification v2.docx`, and the click-through prototype is `../Rite_Solar_Lead_CRM_Prototype_v2.html`.

## First-time setup

Needs Node 20+ and Docker Desktop.

```bash
cp .env.example .env     # local database URL; then set AUTH_SECRET (npx auth secret)
npm install
npm run db:up            # starts PostgreSQL in Docker on 127.0.0.1:5434
npm run db:migrate       # creates the 11 tables
npm run db:seed          # 7 users, 36 districts, dropdown lists, 200 made-up leads
                         # every seeded user signs in with SEED_PASSWORD from .env
npm run db:seed:demo     # optional: 3,000 unassigned leads + a realistic day for each telecaller
npm run dev              # http://localhost:3000
```

## Database commands

| Command | What it does |
|---|---|
| `npm run db:generate` | After editing `src/db/schema.ts`, writes a new SQL migration into `drizzle/` |
| `npm run db:migrate` | Applies pending migrations |
| `npm run db:seed` | Adds sample data. Safe to re-run. |
| `npm run db:studio` | Opens Drizzle Studio to browse the data |

## Login

Auth.js with email and password: the Credentials provider, passwords stored as bcrypt hashes in `users.password_hash`, and JWT sessions that last 12 hours. Seeded logins are `admin@`, `manager@`, `naina@`, `shivani@`, `pallavi@`, `anushree@` and `bharti@example.com`.

- `src/auth.config.ts`: shared settings and the role in the session (no database code)
- `src/auth.ts`: the Credentials provider (checks the user is active and the password matches)
- `src/proxy.ts`: sends anyone not signed in to `/login`
- `src/lib/dal.ts`: `requireUser("manager", "admin")` returns the signed-in user or redirects. Every page and server action must call it, because the proxy alone isn't enough.

## Screens (week 3)

| Screen | Who | What |
|---|---|---|
| `/assign` Assign today | Manager, Admin | One row per telecaller. New leads to give = target − callbacks − left from yesterday (− calls already made). Leave box, daily target, ↩ take back uncalled new leads, ⇄ share callbacks of someone on leave, over-target confirmation. |
| `/leads/unassigned` | Manager, Admin | Last 1,000 / All tabs, source and district filters, 100 a page. View only. |
| `/queue` My queue | Telecaller | Target card, 4 counters, tabs (Today's calls, Switched off, Call again, Appointment & interested, Lost, Marked as done), red target line. |
| `/import` | Manager, Admin | Lead file upload with preview |

`/` sends telecallers to `/queue` and everyone else to `/assign`. "Today" is the IST calendar day, and Sundays are skipped as working days (`src/lib/day.ts`).

Assignment is safe when two people click at once: leads are picked with `FOR UPDATE SKIP LOCKED` and only updated while still unassigned. Check it with `npx tsx --conditions=react-server scripts/dev/race-test.ts`.

## Lead page and calls (week 4)

- `/leads/[id]` opens from the queue or the Unassigned list. Telecallers see only their own leads.
- Every saved call needs an outcome. Some outcomes need more:
  - Call back later and Interested need a next call date.
  - Appointment booked needs a date, time slot, address and segment.
  - Not interested and Not eligible need a reason.
- No answer, Busy and Switched off set the next call automatically: the next working day, or 3 working days later from the 4th attempt.
- When the lead has an appointment, the form becomes "Confirm tomorrow's appointment": Confirmed, Rescheduled or Cancelled.
- Mark as done stays disabled until the call is saved, then opens the next lead in the queue.
- Managers and admins can change a lead's owner and reopen a closed lead (it goes back to Unassigned).

## Appointments and batches (week 5)

- **Appointments** (manager and admin) has four tabs: To export, Upcoming, Changed after export and Export files.
- **Export for SolarOps** puts every booked appointment not yet exported into one CSV (spec §7D), marks them Exported, and moves their leads to "Exported to SolarOps". Each appointment goes into exactly one export, even when two people click at once. Check it with `npx tsx --conditions=react-server scripts/dev/export-race-test.ts`.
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
- Dev check: `npx tsx --conditions=react-server scripts/dev/queue-speed.ts` times each telecaller's queue.

## Nightly job

`npm run job:nightly` (optionally `-- YYYY-MM-DD`; the default is yesterday):
- closes In progress leads as Unreachable after 6 or more unanswered calls spread over 7 or more days;
- writes one `daily_stats` row per telecaller for that day, recounted from the calls.

The same job runs at `GET /api/cron/nightly` with the header `Authorization: Bearer <CRON_SECRET>` (set `CRON_SECRET` in `.env`). Schedule one of them after midnight IST.

## Layout

- `src/db/schema.ts` defines all tables (spec §6). Enforced in the database:
  - mobile number is unique and must be 10 digits
  - every open lead must have a next call date
- `src/db/index.ts` is the shared Drizzle client. It is server-only, so import it only from server components and actions.
- `drizzle/` holds generated SQL migrations. Commit them.
- `scripts/seed.ts` loads development seed data.
- `src/lib/calls/rules.ts` holds the outcome rules; `src/lib/calls/service.ts` saves calls; `src/lib/jobs/nightly.ts` is the nightly job; `src/lib/appointments/service.ts` and `src/lib/batches/service.ts` hold week 5.

## Still to decide (spec §12)
- Whether to add company Microsoft/Google login (an Auth.js provider can be added later)
- Where nightly jobs run
- Where PostgreSQL is hosted in production (managed service in Mumbai, or a company server)
