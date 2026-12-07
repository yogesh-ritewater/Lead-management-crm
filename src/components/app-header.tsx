import Link from "next/link";
import { requireUser } from "@/lib/dal";
import { logout } from "@/app/login/actions";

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

  return (
    <header className="flex items-center justify-between gap-4 border-b border-zinc-200 pb-3 text-sm dark:border-zinc-800">
      <nav className="flex items-center gap-4">
        <span className="font-semibold">Rite Solar Lead CRM</span>
        {links.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            className="text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
          >
            {l.label}
          </Link>
        ))}
      </nav>
      <div className="flex items-center gap-3">
        <span>
          <b>{me.name}</b> · {ROLE_LABEL[me.role]}
        </span>
        <form action={logout}>
          <button className="rounded-md border border-zinc-300 px-3 py-1 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
            Sign out
          </button>
        </form>
      </div>
    </header>
  );
}
