// Dev check of Recall old leads. It writes, so it only runs on a copy whose database name ends in _test:
//   docker exec leadcrm-db createdb -U leadcrm -T leadcrm leadcrm_test
//   DATABASE_URL=postgres://…/leadcrm_test npx tsx scripts/dev/recall-check.ts
import { eq, sql } from "drizzle-orm";
import { db, users } from "@/db";
import { getPlan, setOldCalls } from "@/lib/assign/service";
import { saveCall } from "@/lib/calls/service";
import { addWorkDays, istDate } from "@/lib/day";
import { getQueue } from "@/lib/queue/service";
import { readFilter, recallNote, shareOut } from "@/lib/recall/rules";
import { recallBatch, recallHistory } from "@/lib/recall/history";
import { assignRecall, previewRecall, recallCounts, removeRecall } from "@/lib/recall/service";

const name = (await db.execute<{ d: string }>(sql`select current_database() d`)).rows[0].d;
if (!name.endsWith("_test")) throw new Error(`Refusing to write to ${name}`);
let failed = 0;
const ok = (what: string, pass: boolean, more: unknown = "") => {
  if (!pass) failed++;
  console.log(pass ? "ok  " : "FAIL", what, more);
};
const day = istDate();
const next = addWorkDays(day, 1);
const f = readFilter({}).filter;
/** Fingerprint of every lead except the given ones, and the totals. */
const others = async (ids: number[]) =>
  (await db.execute(sql`select count(*) n, sum(hashtextextended(l::text, 0)) h from leads l where not (id = any(${`{${ids.join(",")}}`}::int[]))`)).rows[0];
const total = async () => Number((await db.execute(sql`select count(*) n from leads`)).rows[0].n);

const tcs = await db.select().from(users).where(eq(users.role, "telecaller"));
const [a, b] = tcs.filter((u) => u.isActive && u.name !== "Manjusha Petkule");
const admin = (await db.select().from(users).where(eq(users.role, "admin")))[0];

const lastEvent = (await db.execute<{ id: number }>(sql`select max(id)::int as id from lead_events`)).rows[0].id;
const on = (c: { waiting: { userId: number; n: number }[] }, u: number) => c.waiting.find((w) => w.userId === u)?.n ?? 0;
let t = Date.now();
const c0 = await recallCounts(f, day);
console.log("counts", c0.total, c0.kinds, "missed", c0.missed, `${Date.now() - t} ms`);
t = Date.now();
await recallCounts(f, day);
console.log("counts again", `${Date.now() - t} ms`);
ok("kinds add up to the total", Object.values(c0.kinds).reduce((s, x) => s + x, 0) === c0.total);
const one = await recallCounts(readFilter({ kinds: "switched" }).filter, day);
const list1 = await previewRecall([{ userId: a.id, count: 1e6, source: null }], readFilter({ kinds: "switched" }).filter);
ok("filtered count = filtered list", one.total === list1[0].leads.length, one.total);
ok("filtered list has only that remark", list1[0].leads.every((l) => l.kind === "switched"));
const dated = readFilter({ from: "2026-09-01", to: "2026-09-30" }).filter;
const listD = (await previewRecall([{ userId: a.id, count: 1e6, source: null }], dated))[0].leads;
ok("date filter", listD.length > 0 && listD.every((l) => l.calledOn! >= "2026-09-01" && l.calledOn! <= "2026-09-30") && (await recallCounts(dated, day)).total === listD.length, listD.length);
ok("bad dates refused", !!readFilter({ from: "2026-13-01" }).error && !!readFilter({ from: "2026-10-02", to: "2026-10-01" }).error);

// Who gets which: her lead source and districts first, exactly as Assign today (pool: newest first)
const L = (id: number, districtId: number | null, source: string) => ({ id, districtId, source });
const share = (pool: ReturnType<typeof L>[], asks: Parameters<typeof shareOut>[1], d: [number, number[]][]) =>
  JSON.stringify([...shareOut(pool, asks, new Map(d.map(([u, x]) => [u, new Set(x)]))).values()]);
const poolX = [L(1, 9, "Raya"), L(2, 5, "Raya"), L(3, 9, "WhatsApp"), L(4, 5, "WhatsApp"), L(5, null, "Raya"), L(6, 7, "WhatsApp")];
ok("own district + source, shared + source, own, shared", share(poolX, [{ userId: 1, count: 6, source: "WhatsApp" }], [[1, [5]]]) === "[[4,3,6,2,1,5]]");
ok("no districts: her source first, then newest", share(poolX, [{ userId: 2, count: 5, source: "WhatsApp" }], []) === "[[3,4,6,1,2]]");
ok("another person's district only as a last resort", share(poolX, [{ userId: 1, count: 5, source: null }, { userId: 3, count: 1, source: null }], [[1, [5]], [3, [9]]]) === "[[2,4,5,6,3],[1]]");
const src = c0.sources.find((x) => x.source === "WhatsApp")!;
const bySrc = (await previewRecall([{ userId: a.id, count: 100, source: "WhatsApp" }], f))[0].leads;
ok("source given first on the real leads", bySrc.filter((l) => l.source === "WhatsApp").length === Math.min(100, src.n), src.n);
const covering = (await db.execute<{ u: number }>(sql`select user_id u from telecaller_districts group by 1 limit 1`)).rows[0]?.u;
if (covering) {
  const own = (await previewRecall([{ userId: covering, count: 100, source: null }], f))[0].leads;
  // She may have fewer than 100 old leads in her districts: then all of those, and first in the list.
  const ownInAll = (await previewRecall([{ userId: covering, count: 1e6, source: null }], f))[0].leads.filter((l) => l.own).length;
  const want = Math.min(100, ownInAll);
  ok("her own districts first on the real leads", own.length === Math.min(100, c0.total) && own.every((l, i) => l.own === i < want), `${want} of 100 (she has ${ownInAll})`);
}

// Give out for today and tomorrow
const p = await previewRecall([{ userId: a.id, count: 30, source: null }, { userId: b.id, count: 20, source: null }], f);
const ids = p.flatMap((l) => l.leads.map((x) => x.id));
ok("preview gives the asked numbers, no lead twice", p[0].leads.length === 30 && p[1].leads.length === 20 && new Set(ids).size === 50);
const [n0, o0, qa0, qb0, plan0] = [await total(), await others(ids), await getQueue(a.id, day), await getQueue(b.id, day), await getPlan(day)];
const lists = p.map((l) => ({ userId: l.userId, leadIds: l.leads.map((x) => x.id) }));
// Two managers press Assign on the same list at the same moment
const both = await Promise.allSettled([assignRecall(lists, admin.id, day), assignRecall(lists, admin.id, day)]);
ok("two at once: one wins, one is refused", both.filter((r) => r.status === "fulfilled").length === 1, (both.find((r) => r.status === "rejected") as PromiseRejectedResult)?.reason?.message);
ok("no lead added or removed", (await total()) === n0);
ok("every other lead untouched", JSON.stringify(await others(ids)) === JSON.stringify(o0));
const [qa, qb, plan1, c1] = [await getQueue(a.id, day), await getQueue(b.id, day), await getPlan(day), await recallCounts(f, day)];
ok("they show under Rescheduled calls", lists[0].leadIds.every((id) => qa.sections.dueToday.some((l) => l.id === id)) && lists[1].leadIds.every((id) => qb.sections.dueToday.some((l) => l.id === id)));
ok("queue grew by exactly 30 and 20; new leads unchanged", qa.toCall - qa0.toCall === 30 && qb.toCall - qb0.toCall === 20 && qa.sections.fresh.length === qa0.sections.fresh.length);
ok("remarks still show", qa.sections.dueToday.filter((l) => ids.includes(l.id)).every((l) => l.remarks || l.lastOutcome));
ok("out of the recall list", c1.total === c0.total - 50, c1.total);
ok("counted as waiting", on(c1, a.id) - on(c0, a.id) === 30 && on(c1, b.id) - on(c0, b.id) === 20);
const pl = (x: typeof plan0) => x.rows.find((r) => r.id === a.id)!;
ok("Assign today: callbacks +30, suggested number and unassigned unchanged", pl(plan1).dueToday - pl(plan0).dueToday === 30 && pl(plan1).toGive === pl(plan0).toGive && plan1.unassigned === plan0.unassigned);
const ev = (await db.execute<{ type: string; n: string }>(sql`select type, count(*) n from lead_events where lead_id = any(${`{${ids.join(",")}}`}::int[]) and id > ${lastEvent} group by 1`)).rows;
ok("history written once per lead", ev.length === 2 && ev.every((e) => Number(e.n) === 50));

// A call takes the lead out of recall for good
const called = lists[0].leadIds[0];
await saveCall({ leadId: called, outcome: "No answer" }, { id: a.id, name: a.name, email: a.email, role: "telecaller", canAssign: false });
// The day passes: uncalled ones come back as "Given, not called"
await db.execute(sql`update leads set next_call_at = next_call_at - interval '1 day' where id = any(${`{${ids.join(",")}}`}::int[])`);
const yesterday = istDate(new Date(Date.now() - 86_400_000));
await db.execute(sql`update lead_events set new_value = ${recallNote(yesterday)} where lead_id = any(${`{${ids.join(",")}}`}::int[]) and new_value = ${recallNote(day)}`);
const c2 = await recallCounts(f, day);
ok("next day: 49 back as given, not called; the called one is not", c2.missed === 49 && c2.total === c0.total - 1, c2.missed);
const again = (await previewRecall([{ userId: b.id, count: 500, source: null }], readFilter({ missed: "1" }).filter))[0].leads;
ok("missed filter lists exactly them", again.length === 49 && again.every((l) => ids.includes(l.id) && l.id !== called));

// A lead called between preview and assign: all refused
const p3 = (await previewRecall([{ userId: a.id, count: 10, source: null }], f))[0].leads.map((l) => l.id);
await db.execute(sql`update leads set status = 'Not interested', next_call_at = null where id = ${p3[0]}`);
const h3 = await others([]);
const r3 = await assignRecall([{ userId: a.id, leadIds: p3 }], admin.id, day).then(() => "assigned", (e) => e.message);
ok("a lead changed since the preview: nothing assigned", r3.startsWith("1 of these leads") && JSON.stringify(await others([])) === JSON.stringify(h3), r3);

// Tomorrow
const p4 = p3.slice(1);
const t0 = (await getQueue(a.id, day)).toCall;
await assignRecall([{ userId: a.id, leadIds: p4 }], admin.id, next);
const qn = await getQueue(a.id, next);
ok("for tomorrow: on tomorrow's list, not today's", (await getQueue(a.id, day)).toCall === t0 && p4.every((id) => qn.sections.dueToday.some((l) => l.id === id)));

// Clear / Remove: everything exactly as before, called leads stay. Earlier next call dates come back too.
const snap = async (x: number[]) => JSON.stringify((await db.execute(sql`select id, owner_id, assigned_at, next_call_at, status from leads where id = any(${`{${x.join(",")}}`}::int[]) order by id`)).rows);
const dueOf = async (u: number) => (await recallCounts(f, day)).waiting.find((w) => w.userId === u)?.n ?? 0;
await removeRecall(b.id, admin.id, day); // from a clean start
const start = await dueOf(b.id);
const pool5 = (await previewRecall([{ userId: b.id, count: 1e6, source: null }], f))[0].leads.map((l) => l.id);
const dated5 = (await db.execute<{ id: number }>(sql`select id from leads where id = any(${`{${pool5.join(",")}}`}::int[]) and next_call_at is not null limit 5`)).rows.map((r) => r.id);
const p5 = [...new Set([...dated5, ...pool5.slice(100, 115)])];
const [before5, total5, missed5] = [await snap(p5), (await recallCounts(f, day)).total, (await recallCounts(f, day)).missed];
await assignRecall([{ userId: b.id, leadIds: p5 }], admin.id, day);
ok("given: counted on her list", start === 0 && (await dueOf(b.id)) === p5.length, `${p5.length}, ${dated5.length} with an old next call date`);
const o5 = await others(p5);
ok("Remove: takes back all", (await removeRecall(b.id, admin.id, day)) === p5.length && (await dueOf(b.id)) === 0);
ok("Remove: leads exactly as before, others untouched", (await snap(p5)) === before5 && JSON.stringify(await others(p5)) === JSON.stringify(o5));
const c5 = await recallCounts(f, day);
ok("Remove: back in the recall list, not marked as missed", c5.total === total5 && c5.missed === missed5);
await assignRecall([{ userId: b.id, leadIds: p5 }], admin.id, day);
await saveCall({ leadId: p5[0], outcome: "No answer" }, { id: b.id, name: b.name, email: b.email, role: "telecaller", canAssign: false });
const more = pool5.slice(200, 210);
await assignRecall([{ userId: b.id, leadIds: more }], admin.id, day);
ok("Assign more: added on top", (await dueOf(b.id)) === p5.length - 1 + 10);
const fresh = (await previewRecall([{ userId: b.id, count: 12, source: null }], f, [b.id], day))[0].leads.map((l) => l.id);
await assignRecall([{ userId: b.id, leadIds: [...new Set([...fresh.slice(0, 10), more[0], p5[1]])] }], admin.id, day, [b.id]);
const own5 = (await db.execute<{ owner_id: number }>(sql`select owner_id from leads where id = ${p5[0]}`)).rows[0].owner_id;
ok("Clear and assign: only the fresh set (may include cleared ones); the called lead stays", (await dueOf(b.id)) === new Set([...fresh.slice(0, 10), more[0], p5[1]]).size && own5 === b.id);
const line = (await db.execute<{ old_value: string; new_value: string }>(sql`select old_value, new_value from lead_events where lead_id = ${p5[1]} and new_value like 'Recall of%' order by id desc limit 1`)).rows[0];
console.log("log line:", line.old_value, "→", line.new_value);
const r5 = await assignRecall([{ userId: b.id, leadIds: [p5[0]] }], admin.id, day, [b.id]).then(() => "assigned", (e) => e.message);
ok("a refused assignment clears nothing", r5.startsWith("1 of these") && (await dueOf(b.id)) >= 10);
// History panel: b's five recalls above, each lead counted once, with what became of it
let th = Date.now();
const h = await recallHistory(1000);
console.log("history", h.total, "entries", Date.now() - th, "ms");
const mine = h.batches.filter((x) => x.userId === b.id);
const [last, second, first] = mine; // newest first: clear and assign, assign more, given again
ok("history: results add up in every entry", h.total === new Set(h.batches.map((x) => x.on)).size && h.batches.every((x) => x.called + x.back + x.waiting + x.missed === x.given));
ok("history: the fresh set is still to call", last.given === last.waiting && last.waiting === (await dueOf(b.id)), `${last.given}`);
ok("history: cleared leads show as taken back", second.given === 10 && second.back === 10);
ok("history: 1 called, the rest taken back", first.given === p5.length && first.called === 1 && first.back === p5.length - 1);
ok("history: a removed recall shows as taken back", mine[3].given === p5.length && mine[3].back === p5.length);
const bl = await recallBatch(first.at, b.id);
const calledLead = bl.find((l) => l.id === p5[0]);
ok("history: leads of one entry", bl.length === first.given && calledLead?.outcome === "No answer" && !!calledLead.when && bl.filter((l) => l.result === "back").every((l) => l.when && l.backBy === admin.name));
const dates5 = (await db.execute<{ d: string | null }>(sql`select lead_date::text as d from leads where id = any(${`{${p5.join(",")}}`}::int[])`)).rows.flatMap((r) => r.d ?? []).sort();
ok("history: lead dates are the first and last of its leads", first.from === (dates5[0] ?? null) && first.to === (dates5.at(-1) ?? null), `${first.from} to ${first.to}`);
const owners5 = new Map((JSON.parse(before5) as { id: number; owner_id: number | null }[]).map((l) => [l.id, l.owner_id]));
const nameOf = new Map((await db.execute<{ id: number; name: string }>(sql`select id, name from users`)).rows.map((u) => [u.id, u.name]));
ok("history: telecaller before is right", bl.every((l) => l.before === (nameOf.get(owners5.get(l.id) ?? 0) ?? null)));
const missedB = h.batches.find((x) => x.userId === a.id && x.missed);
ok("history: a past day not called shows as not called", !!missedB && missedB.waiting === 0, JSON.stringify(missedB));
// An assignment two days ago: its own day, and a day is never cut in half
await db.execute(sql`update lead_events set at = at - interval '2 days' where at = ${mine[3].at}::timestamptz`);
const [d1, d2] = [await recallHistory(1), await recallHistory(2)];
ok("history: limited by whole days, newest first", d1.total === h.total + 1 && d1.batches.length === h.batches.length - 1 && new Set(d1.batches.map((x) => x.on)).size === 1 && d2.batches.length === h.batches.length && d2.batches.at(-1)!.on < d2.batches[0].on, `${d1.batches.length} and ${d2.batches.length}`);
// Recalls made before the earlier state was kept hold only the telecaller's id
await db.execute(sql`update lead_events set old_value = substring(old_value from '\\(#(\\d+)\\)') where type = 'edited' and new_value like 'Recall of an old lead%'`);
ok("older recalls can be taken back too", (await removeRecall(b.id, admin.id, day)) > 0 && (await dueOf(b.id)) === 0);
// The switch on Assign today
await setOldCalls(a.id, true);
const off = (await getPlan(day)).rows;
ok("switched off: on old leads, no new leads suggested, others unchanged", off.every((r) => r.oldCalls === (r.id === a.id) && r.toGive === (r.onLeave || r.oldCalls ? 0 : r.room)));
await setOldCalls(a.id, false);
ok("switched on again: the suggestion is back", (await getPlan(day)).rows.every((r) => !r.oldCalls && r.toGive === (r.onLeave ? 0 : r.room)));
console.log(failed ? `${failed} FAILED` : "all passed");
process.exit(failed ? 1 : 0);
