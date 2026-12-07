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

## Layout

- `src/db/schema.ts` defines all tables (spec §6). Enforced in the database:
  - mobile number is unique and must be 10 digits
  - every open lead must have a next call date
- `src/db/index.ts` is the shared Drizzle client. It is server-only, so import it only from server components and actions.
- `drizzle/` holds generated SQL migrations. Commit them.
- `scripts/seed.ts` loads development seed data.

## Still to decide (spec §12)
- Whether to add company Microsoft/Google login (an Auth.js provider can be added later)
- Where nightly jobs run
- Where PostgreSQL is hosted in production (managed service in Mumbai, or a company server)
