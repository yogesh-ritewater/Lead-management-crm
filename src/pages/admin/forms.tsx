import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { Alert } from "@/components/ui";
import {
  addLookupAction,
  addUserAction,
  deleteUserAction,
  resetPasswordAction,
  setActiveAction,
  setLookupActiveAction,
  setRoleAction,
  type AdminState,
} from "./actions";

const input = "mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900";
const small = "btn-ghost btn-sm";

/** Two Calling Manager accesses: the full one, and VO (view only): no assigning, adding or importing leads. */
function RoleOptions() {
  return (
    <>
      <option value="telecaller">Telecaller</option>
      <option value="manager">Calling Manager</option>
      <option value="manager_view">Calling Manager (VO)</option>
      <option value="admin">Admin</option>
    </>
  );
}

function Result({ state }: { state: AdminState }) {
  if (!state) return null;
  return state.ok ? <Alert tone="green">{state.message}</Alert> : <Alert tone="red">{state.error}</Alert>;
}

/** "+ Add user" button: the form opens in a popup and closes once the user is added. */
export function AddUserButton() {
  const ref = useRef<HTMLDialogElement>(null);
  const [n, setN] = useState(0); // a fresh, empty form each time it opens
  return (
    <>
      <button
        type="button"
        className="btn"
        onClick={() => {
          setN((x) => x + 1);
          ref.current?.showModal();
        }}
      >
        + Add user
      </button>
      <dialog
        ref={ref}
        onClick={(e) => e.target === ref.current && ref.current.close()}
        className="m-auto w-[min(42rem,calc(100vw-2rem))] rounded-2xl border border-zinc-200 p-0 shadow-xl backdrop:bg-black/40"
      >
        <div className="p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-semibold">Add a user</h2>
            <button type="button" onClick={() => ref.current?.close()} aria-label="Close" className="rounded-md px-2 text-xl text-zinc-500 hover:bg-zinc-100">
              ×
            </button>
          </div>
          <AddUserForm key={n} onDone={() => ref.current?.close()} />
        </div>
      </dialog>
    </>
  );
}

export function AddUserForm({ onDone }: { onDone?: () => void }) {
  const [state, action, busy] = useActionState(addUserAction, null);
  useEffect(() => {
    if (state?.ok) onDone?.();
  }, [state, onDone]);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2">
      <label className="text-sm">
        Name *
        <input name="name" required className={input} />
      </label>
      <label className="text-sm">
        Email *
        <input name="email" type="email" required className={input} />
      </label>
      <label className="text-sm">
        Role *
        <select name="role" required defaultValue="telecaller" className={input}>
          <RoleOptions />
        </select>
      </label>
      <label className="text-sm">
        Phone
        <input name="phone" className={input} />
      </label>
      <label className="text-sm">
        First password *
        <input name="password" type="password" required minLength={8} autoComplete="new-password" className={input} />
      </label>
      <div className="flex items-end justify-end gap-2 sm:col-span-2">
        {onDone && (
          <button type="button" onClick={onDone} className="btn-ghost">
            Cancel
          </button>
        )}
        <button disabled={busy} className="btn">
          {busy ? "Adding…" : "Add user"}
        </button>
      </div>
      <div className="sm:col-span-2">
        <Result state={state} />
      </div>
    </form>
  );
}

const ROLE_NAME: Record<string, string> = { telecaller: "Telecaller", manager: "Calling Manager", manager_view: "Calling Manager (VO)", admin: "Admin" };

/** Changing a role needs the admin's own password, so it can't happen by a wrong click or on an unattended screen. */
function RoleDialog({ name, role, onClose, onSave }: { name: string; role: string; onClose: () => void; onSave: (password: string) => Promise<AdminState> }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  useEffect(() => ref.current?.showModal(), []);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      className="m-auto w-[min(26rem,calc(100vw-2rem))] whitespace-normal rounded-2xl border border-zinc-200 p-5 text-left text-zinc-900 shadow-xl backdrop:bg-black/40"
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await onSave(password);
            if (r && !r.ok) {
              setError(r.error);
              setPassword("");
            }
          });
        }}
      >
        <h2 className="text-lg font-semibold">Change role</h2>
        <p className="text-sm">
          <b>{name}</b> will become <b>{ROLE_NAME[role] ?? role}</b>.
        </p>
        <label className="block text-sm">
          Your password
          {/* new-password: the browser must not fill it in by itself. */}
          <input type="password" autoFocus required autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={input} />
        </label>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn" disabled={busy || !password}>
            {busy ? "Checking…" : "Change role"}
          </button>
        </div>
      </form>
    </dialog>
  );
}

export function UserControls({ id, name, role, isActive, self }: { id: number; name: string; role: string; isActive: boolean; self: boolean }) {
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<AdminState>(null);
  const [pw, setPw] = useState<string | null>(null);
  const [newRole, setNewRole] = useState<string | null>(null);
  const go = (fn: () => Promise<AdminState>) => start(async () => setMsg(await fn()));
  return (
    <div className="space-y-1">
      {/* One line, narrow enough for a laptop; it may wrap only while a new password is being typed. */}
      <div className={`flex items-center justify-end gap-1 ${pw === null ? "" : "flex-wrap"}`}>
        <select
          disabled={busy || self}
          aria-label={`${name}'s role`}
          value={role}
          onChange={(e) => {
            setMsg(null);
            setNewRole(e.target.value);
          }}
          className="w-36 rounded-md border border-zinc-300 !pl-1.5 !pr-0 py-1 !text-[11px] dark:border-zinc-700 dark:bg-zinc-900"
        >
          <RoleOptions />
        </select>
        {pw === null ? (
          <button disabled={busy} onClick={() => setPw("")} className={`${small} !px-1.5`}>
            Set password
          </button>
        ) : (
          <>
            <input
              type="password"
              autoComplete="new-password"
              placeholder="New password (8+)"
              value={pw}
              onChange={(e) => setPw(e.target.value)}
              className="w-36 rounded-md border border-zinc-300 px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900"
            />
            <button disabled={busy} onClick={() => go(async () => { const r = await resetPasswordAction(id, pw); if (r?.ok) setPw(null); return r; })} className={`${small} !px-1.5`}>
              Save
            </button>
          </>
        )}
        {!self && (
          <button disabled={busy} onClick={() => go(() => setActiveAction(id, !isActive))} className={`${small} !px-1.5`}>
            {isActive ? "Switch off" : "Switch on"}
          </button>
        )}
        {!self && (
          <button
            disabled={busy}
            onClick={() => {
              if (window.confirm(`Delete ${name}? This can't be undone.`)) go(() => deleteUserAction(id));
            }}
            className="btn-sm rounded-lg border border-red-200 bg-white !px-1.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
          >
            Delete
          </button>
        )}
      </div>
      {newRole && (
        <RoleDialog
          name={name}
          role={newRole}
          onClose={() => setNewRole(null)}
          onSave={async (password) => {
            const r = await setRoleAction(id, newRole, password);
            if (!r?.ok) return r;
            setNewRole(null);
            setMsg(r);
            return null;
          }}
        />
      )}
      {msg && <div className={`text-right text-xs ${msg.ok ? "text-green-700" : "text-red-600"}`}>{msg.ok ? msg.message : msg.error}</div>}
    </div>
  );
}

export function AddLookupForm({ list }: { list: string }) {
  const [state, action, busy] = useActionState(addLookupAction, null);
  return (
    <form action={action} className="mt-3 space-y-2">
      <input type="hidden" name="list" value={list} />
      <div className="flex gap-2">
        <input name="value" required placeholder="New value" className="flex-1 rounded-md border border-zinc-300 px-2 py-1 text-sm dark:border-zinc-700 dark:bg-zinc-900" />
        <button disabled={busy} className={small}>
          Add
        </button>
      </div>
      {state && !state.ok && <p className="text-xs text-red-600">{state.error}</p>}
    </form>
  );
}

export function LookupToggle({ id, isActive }: { id: number; isActive: boolean }) {
  const [busy, start] = useTransition();
  return (
    <button disabled={busy} onClick={() => start(() => setLookupActiveAction(id, !isActive))} className={small}>
      {isActive ? "Switch off" : "Switch on"}
    </button>
  );
}
