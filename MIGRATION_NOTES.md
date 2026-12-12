# Next.js → Vite migration notes

The app moved from Next.js (see the `develop` branch history) to this stack on 12 Dec 2026: same screens, same markup and classes, same database, same `src/lib` code.
Only the stack changed: **Vite + React Router + TanStack Query** in the browser, **Hono** on the server.

## How the pieces map

| Next.js (crm)                              | Vite (crm-vite)                                                        |
|--------------------------------------------|------------------------------------------------------------------------|
| Server component page `page.tsx`           | `page.data.ts` ("use server", `load…()` returns the data) + client `page.tsx` calling `useServerData(load…, args)` |
| `"use server"` actions                     | Unchanged files. The Vite plugin turns them into fetch stubs in the browser; `server/index.ts` runs them at `POST /api/rpc/<file>#<name>` |
| `route.ts` (downloads)                     | Unchanged files, served at `/api/<same path>` (e.g. `/api/queue/export`) |
| `next/link`, `next/navigation` (client)    | `@/router` (`Link`, `useRouter`, `usePathname`, `useSearchParams`, `useParams`) |
| `redirect`, `notFound`, `cookies`, `revalidatePath`, React `cache` on the server | `@/server/request` (same names) |
| next-auth                                  | `src/auth.ts`: signed `session` cookie, 12 h, same checks              |
| `export const metadata = { title }`        | `<title>{TITLE}</title>` inside the page (React 19 puts it in `<head>`) |
| `searchParams` / `params` props            | `useSearchObject()` / `useParams()`                                     |
| `revalidatePath` / `router.refresh()`      | Any server call whose name doesn't start with `load`/`ping` refetches the data on screen |
| `src/app/(app)/layout.tsx` + AppHeader     | Same layout; header data from `loadHeader()` in `layout.data.ts`        |

## Rules for browser files
- Never import a value from `@/db`, `drizzle-orm`, `@/lib/dal`, `@/lib/state` or a `lib/**/service.ts` in a page or component.
  `import type` is fine. The build stops with the importer's name if this happens.
- Server data goes through a `load…` function in a `"use server"` file. It can return Dates, Maps and Sets (superjson).
