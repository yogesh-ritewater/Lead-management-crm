"use client";

import { useActionState, useState, useTransition } from "react";
import { Alert } from "@/components/ui";
import {
  addLookupAction,
  addUserAction,
  resetPasswordAction,
  setActiveAction,
  setLookupActiveAction,
  setRoleAction,
  type AdminState,
} from "./actions";

const input = "mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900";
const small = "rounded-md border border-zinc-300 px-2 py-1 text-xs hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800";

function Result({ state }: { state: AdminState }) {
  if (!state) return null;
  return state.ok ? <Alert tone="green">{state.message}</Alert> : <Alert tone="red">{state.error}</Alert>;
}

export function AddUserForm() {
  const [state, action, busy] = useActionState(addUserAction, null);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
      <label className="text-sm lg:col-span-1">
        Name *
        <input name="name" required className={input} />
      </label>
      <label className="text-sm lg:col-span-2">
        Email *
        <input name="email" type="email" required className={input} />
      </label>
      <label className="text-sm">
        Role *
        <select name="role" required defaultValue="telecaller" className={input}>
          <option value="telecaller">Telecaller</option>
          <option value="manager">Calling Manager</option>
          <option value="admin">Admin</option>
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
      <div className="flex items-end lg:col-span-6">
        <button disabled={busy} className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50">
          {busy ? "Adding…" : "Add user"}
        </button>
      </div>
      <div className="sm:col-span-2 lg:col-span-6">
        <Result state={state} />
      </div>
    </form>
  );
}

export function UserControls({ id, role, isActive, self }: { id: number; role: string; isActive: boolean; self: boolean }) {
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<AdminState>(null);
  const [pw, setPw] = useState<string | null>(null);
  const go = (fn: () => Promise<AdminState>) => start(async () => setMsg(await fn()));
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <select
          disabled={busy || self}
          defaultValue={role}
          onChange={(e) => go(() => setRoleAction(id, e.target.value))}
          className="rounded-md border border-zinc-300 px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900"
        >
          <option value="telecaller">Telecaller</option>
          <option value="manager">Calling Manager</option>
          <option value="admin">Admin</option>
        </select>
        {pw === null ? (
          <button disabled={busy} onClick={() => setPw("")} className={small}>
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
            <button disabled={busy} onClick={() => go(async () => { const r = await resetPasswordAction(id, pw); if (r?.ok) setPw(null); return r; })} className={small}>
              Save
            </button>
          </>
        )}
        {!self && (
          <button disabled={busy} onClick={() => go(() => setActiveAction(id, !isActive))} className={small}>
            {isActive ? "Switch off" : "Switch on"}
          </button>
        )}
      </div>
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
