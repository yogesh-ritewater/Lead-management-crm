"use server";

import { getLog, isLogKind, logUsers } from "@/lib/admin/log";
import { requireUser } from "@/lib/dal";
import { istDate } from "@/lib/day";

type SP = { day?: string; who?: string; what?: string; lead?: string; page?: string };

export async function loadLogPage(sp: SP) {
  await requireUser("admin");
  const today = istDate();
  const day = sp.day && /^\d{4}-\d{2}-\d{2}$/.test(sp.day) && sp.day <= today ? sp.day : today;
  const who = sp.who === "system" ? 0 : Number(sp.who) > 0 ? Number(sp.who) : null;
  const kind = isLogKind(sp.what) ? sp.what : null;
  const leadId = Number(sp.lead) > 0 ? Math.floor(Number(sp.lead)) : null;
  const page = Math.max(1, Math.floor(Number(sp.page)) || 1);
  const size = 100;

  const [log, people] = await Promise.all([getLog({ day, userId: who, kind, leadId }, page, size), logUsers()]);
  return { today, day, kind, leadId, page, size, log, people };
}
