import Link from "next/link";
import { requireUser } from "@/lib/dal";
import { logout } from "@/app/login/actions";
import { PageMemory } from "./back-link";
import { NavLinks } from "./nav-links";

const ROLE_LABEL = { admin: "Admin", manager: "Calling Manager", telecaller: "Telecaller" } as const;

/** Top bar with the menu for the signed-in user's role. Reads the session, so render it inside <Suspense>. */
export async function AppHeader() {
  const me = await requireUser();
  const links =
    me.role === "telecaller"
      ? [{ href: "/queue", label: "My queue" }]
      : [
          { href: "/dashboard", label: "Dashboard" },
          { href: "/assign", label: "Assign today" },
          { href: "/leads/unassigned", label: "Unassigned leads" },
          { href: "/master-sheet", label: "Master sheet" },
          { href: "/import", label: "Import leads" },
          { href: "/appointments", label: "Appointments" },
          { href: "/batches", label: "Batches" },
          ...(me.role === "admin"
            ? [
                { href: "/admin/users", label: "Users" },
                { href: "/admin/lists", label: "Lists" },
              ]
            : []),
        ];

  const initials = me.name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <header className="-mt-6 mx-[calc(50%-50vw)] border-b-[3px] border-brand bg-navy text-sm text-white shadow-sm">
      <PageMemory />
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-6 py-2.5">
        <nav className="flex min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none]">
          <Link href={links[0].href} className="mr-4 flex shrink-0 items-center gap-2 font-semibold">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand text-base font-bold text-white">R</span>
            <span className="leading-tight">
              Rite Solar
              <span className="block text-[11px] font-normal text-blue-200">Lead CRM</span>
            </span>
          </Link>
          <NavLinks links={links} />
        </nav>
        <div className="flex shrink-0 items-center gap-3">
          <span className="grid h-8 w-8 place-items-center rounded-full bg-white/15 text-xs font-semibold">{initials}</span>
          <span className="hidden leading-tight sm:block">
            <span className="block font-medium">{me.name}</span>
            <span className="block text-[11px] text-blue-200">{ROLE_LABEL[me.role]}</span>
          </span>
          <form action={logout}>
            <button className="rounded-md border border-white/25 px-3 py-1.5 text-white/90 transition-colors hover:bg-white/10 hover:text-white">
              Sign out
            </button>
          </form>
        </div>
      </div>
    </header>
  );
}
