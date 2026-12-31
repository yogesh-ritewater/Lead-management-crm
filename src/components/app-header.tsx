import { Link, useServerData } from "@/router";
import { logout } from "@/pages/login/actions";
import { loadHeader } from "@/layouts/app-layout.data";
import { ActivePing } from "./active-ping";
import { PageMemory } from "./back-link";
import { NavLinks } from "./nav-links";
import { SettingsMenu } from "./settings-menu";
import { StatePicker } from "./state-picker";

const ROLE_LABEL = { admin: "Admin", manager: "Calling Manager", telecaller: "Telecaller" } as const;

/** Top bar with the menu for the signed-in user's role. Drawn once by src/layouts/app-layout.tsx, inside <Suspense>. */
export function AppHeader() {
  const data = useServerData(loadHeader);
  // Signed out (the app is on its way to the login page): no bar, rather than an error screen.
  if (!data) return null;
  const { me, states, stateId } = data;
  const links =
    me.role === "telecaller"
      ? [
          { href: "/queue", label: "My queue" },
          { href: "/queue/all", label: "All my leads" },
        ]
      : [
          { href: "/dashboard", label: "Dashboard" },
          { href: "/assign", label: "Assign today" },
          { href: "/recall", label: "Recall old leads" },
          { href: "/leads", label: "Leads" },
          { href: "/appointments/booked", label: "Appointments" },
        ];
  // ⚙ Settings menu: Add lead and Import leads for Calling Managers (not VO, who get no menu); admins also get Daily notes and the admin pages.
  const work =
    !me.canAssign
      ? []
      : [
          { href: "/leads/add", label: "Add lead", hint: "Type in one lead, with its appointment" },
          { href: "/import", label: "Import leads", hint: "Upload lead files and sheet updates" },
          ...(me.role === "admin" ? [{ href: "/dashboard/notes", label: "Daily notes", hint: "What each telecaller wrote" }] : []),
        ];
  const settings = [
    ...work,
    ...(me.role === "admin"
      ? [
          { href: "/admin/users", label: "Users", hint: "Logins, roles, passwords" },
          { href: "/admin/states", label: "States and districts", hint: "Add states and their districts" },
          { href: "/admin/lists", label: "Dropdown lists", hint: "Lead sources, reasons, slots" },
          { href: "/admin/log", label: "Activity log", hint: "Who did what, day by day" },
        ]
      : []),
  ];

  const initials = me.name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const logo = (
    <>
      <svg viewBox="0 0 32 32" className="h-8 w-8 text-amber-400 max-md:h-7 max-md:w-7" aria-hidden>
        <circle cx="16" cy="16" r="6.5" fill="currentColor" />
        <g stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M16 2.5v4M16 25.5v4M2.5 16h4M25.5 16h4M6.5 6.5l2.8 2.8M22.7 22.7l2.8 2.8M6.5 25.5l2.8-2.8M22.7 9.3l2.8-2.8" />
        </g>
      </svg>
      <span className="leading-tight text-base font-semibold text-white max-md:text-sm">
        Rite Solar
        <span className="block text-[11px] font-normal text-blue-200 max-md:text-[10px]">Lead CRM</span>
      </span>
    </>
  );

  return (
    <header className="border-b border-navy bg-navy text-sm text-white shadow-md">
      <PageMemory />
      <ActivePing leadPagesReport={me.role === "telecaller"} />
      {/* Phones: two rows (logo and buttons, then the menu links, swipeable). Only max-md: classes, so desktop is unchanged. */}
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-6 py-3 max-md:flex-wrap max-md:gap-x-2 max-md:gap-y-1 max-md:px-3 max-md:py-2">
        <Link href={links[0].href} className="flex shrink-0 items-center gap-1.5 font-semibold md:hidden">
          {logo}
        </Link>
        <nav className="flex min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none] max-md:order-last max-md:-mx-1 max-md:w-full">
          <Link href={links[0].href} className="mr-4 flex shrink-0 items-center gap-2 font-semibold max-md:hidden">
            {logo}
          </Link>
          <NavLinks links={links} />
        </nav>
        <div className="flex shrink-0 items-center gap-3 max-md:ml-auto max-md:gap-1.5">
          {states.length > 0 && <StatePicker states={states} current={stateId} />}
          {settings.length > 0 && <SettingsMenu links={settings} />}
          <span className="grid h-9 w-9 place-items-center rounded-full bg-brand text-sm font-semibold text-white max-md:hidden">{initials}</span>
          <span className="hidden leading-tight sm:block">
            <span className="block font-medium text-white">{me.name}</span>
            <span className="block text-[11px] text-blue-200">{me.role === "manager" && !me.canAssign ? "Calling Manager (VO)" : ROLE_LABEL[me.role]}</span>
          </span>
          <form action={logout}>
            <button className="rounded-lg border border-white/25 px-3 py-1.5 text-white/90 transition-colors hover:bg-white/10 hover:text-white max-md:px-2 max-md:text-xs">
              Sign out
            </button>
          </form>
        </div>
      </div>
    </header>
  );
}
