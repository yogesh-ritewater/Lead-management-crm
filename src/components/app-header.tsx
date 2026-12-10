import Link from "next/link";
import { requireUser } from "@/lib/dal";
import { logout } from "@/app/login/actions";
import { ActivePing } from "./active-ping";
import { PageMemory } from "./back-link";
import { NavLinks } from "./nav-links";
import { SettingsMenu } from "./settings-menu";
import { StatePicker } from "./state-picker";
import { activeStates, currentStateId } from "@/lib/state";

const ROLE_LABEL = { admin: "Admin", manager: "Calling Manager", telecaller: "Telecaller" } as const;

/** Top bar with the menu for the signed-in user's role. Drawn once by src/app/(app)/layout.tsx, inside <Suspense>. */
export async function AppHeader() {
  const me = await requireUser();
  const [states, stateId] = await Promise.all([activeStates(), currentStateId()]);
  const links =
    me.role === "telecaller"
      ? [
          { href: "/queue", label: "My queue" },
          { href: "/queue/all", label: "All my leads" },
        ]
      : [
          { href: "/dashboard", label: "Dashboard" },
          { href: "/assign", label: "Assign today" },
          { href: "/leads/unassigned", label: "Leads" },
          { href: "/import", label: "Import leads" },
          { href: "/appointments", label: "Appointments" },
          { href: "/dashboard/notes", label: "Daily notes" },
        ];
  // Admin pages live under the ⚙ Settings menu, not as tabs.
  const settings =
    me.role === "admin"
      ? [
          { href: "/admin/users", label: "Users", hint: "Logins, roles, passwords" },
          { href: "/admin/states", label: "States and districts", hint: "Add states and their districts" },
          { href: "/admin/lists", label: "Dropdown lists", hint: "Lead sources, reasons, slots" },
          { href: "/admin/log", label: "Activity log", hint: "Who did what, day by day" },
        ]
      : [];

  const initials = me.name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <header className="border-b border-navy bg-navy text-sm text-white shadow-md">
      <PageMemory />
      {me.role === "telecaller" && <ActivePing />}
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-6 py-3">
        <nav className="flex min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none]">
          <Link href={links[0].href} className="mr-4 flex shrink-0 items-center gap-2 font-semibold">
            <svg viewBox="0 0 32 32" className="h-8 w-8 text-amber-400" aria-hidden>
              <circle cx="16" cy="16" r="6.5" fill="currentColor" />
              <g stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M16 2.5v4M16 25.5v4M2.5 16h4M25.5 16h4M6.5 6.5l2.8 2.8M22.7 22.7l2.8 2.8M6.5 25.5l2.8-2.8M22.7 9.3l2.8-2.8" />
              </g>
            </svg>
            <span className="leading-tight text-base font-semibold text-white">
              Rite Solar
              <span className="block text-[11px] font-normal text-blue-200">Lead CRM</span>
            </span>
          </Link>
          <NavLinks links={links} />
        </nav>
        <div className="flex shrink-0 items-center gap-3">
          {states.length > 0 && <StatePicker states={states} current={stateId} />}
          {settings.length > 0 && <SettingsMenu links={settings} />}
          <span className="grid h-9 w-9 place-items-center rounded-full bg-brand text-sm font-semibold text-white">{initials}</span>
          <span className="hidden leading-tight sm:block">
            <span className="block font-medium text-white">{me.name}</span>
            <span className="block text-[11px] text-blue-200">{ROLE_LABEL[me.role]}</span>
          </span>
          <form action={logout}>
            <button className="rounded-lg border border-white/25 px-3 py-1.5 text-white/90 transition-colors hover:bg-white/10 hover:text-white">
              Sign out
            </button>
          </form>
        </div>
      </div>
    </header>
  );
}
