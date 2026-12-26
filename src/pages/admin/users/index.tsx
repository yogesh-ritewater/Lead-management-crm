import { useServerData } from "@/router";
import { PageTitle, n, tableWrap, tbodyCls, td, th, theadCls } from "@/components/ui";
import { ago, sameDay, when } from "@/pages/assign/assign-table";
import { AddUserButton, UserControls } from "../forms";
import { loadUsersPage } from "./data";

const TITLE = "Users · Rite Solar Lead CRM";

export default function UsersPage() {
  return (
    <main className="mx-auto w-full max-w-7xl px-6 pb-6">
      <title>{TITLE}</title>
      <>
        <Body />
      </>
    </main>
  );
}

const ROLE = { admin: "Admin", manager: "Calling Manager", telecaller: "Telecaller" } as const;

/** Green dot: in the CRM now (its page reports every 30 seconds). Grey dot: when it was last open. */
function LastActive({ at, idleSec }: { at: string | null; idleSec: number | null }) {
  const online = idleSec != null && idleSec < 90;
  const now = at ? Date.parse(at) + (idleSec ?? 0) * 1000 : 0;
  const text = !at ? "Not seen yet" : online ? "Active now" : sameDay(Date.parse(at), now) ? `${ago(now - Date.parse(at))} ago` : when(Date.parse(at), now);
  return (
    <span className="inline-flex items-center gap-1.5" title={at ? `Last active: ${when(Date.parse(at), now)}` : "Has not opened the CRM since this was added"}>
      <span className={`h-2 w-2 shrink-0 rounded-full ${online ? "bg-green-600" : "bg-zinc-300"}`} aria-hidden />
      <span className={`text-xs ${online ? "text-green-700" : "text-zinc-600"}`}>{text}</span>
    </span>
  );
}

function Body() {
  const { meId, list } = useServerData(loadUsersPage);
  return (
    <>
      <div className="flex items-center justify-between gap-4">
        <PageTitle title="Users" />
        {/* Same top gap as the title (mt-5), so the button sits level with it, clear of the top bar. */}
        <div className="mt-5">
          <AddUserButton />
        </div>
      </div>
      <div className={`mt-4 ${tableWrap}`}>
        <table className="w-full text-sm">
          <thead className={theadCls}>
            <tr>
              {["Name", "Email", "Role", "Phone", "Status", ""].map((h, i) => (
                <th key={i} className={th}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className={tbodyCls}>
            {list.map((u) => (
              <tr key={u.id} className={u.isActive ? "" : "text-zinc-400"}>
                <td className={td}>{u.name}</td>
                <td className={td}>{u.email}</td>
                <td className={td}>{u.role === "manager" && !u.canAssign ? "Calling Manager (VO)" : ROLE[u.role]}</td>
                <td className={td}>{u.phone ?? "—"}</td>
                <td className={td}>
                  {!u.isActive ? "Switched off" : u.canLogIn ? <LastActive at={u.lastActiveAt} idleSec={u.idleSec} /> : "No password yet"}
                  {/* A switched-off telecaller still holding unfinished leads: they need another owner. */}
                  {!u.isActive && u.openLeads > 0 && (
                    <div className="max-w-32 whitespace-normal text-xs text-red-600">Reassign her {n(u.openLeads)} open leads</div>
                  )}
                </td>
                <td className={td}>
                  <UserControls id={u.id} name={u.name} role={u.role === "manager" && !u.canAssign ? "manager_view" : u.role} isActive={u.isActive} self={u.id === meId} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
