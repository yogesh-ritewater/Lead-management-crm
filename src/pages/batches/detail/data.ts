"use server";

import { getBatch } from "@/lib/batches/service";
import { requireUser } from "@/lib/dal";
import { istDate } from "@/lib/day";
import { notFound } from "@/server/request";

export async function loadBatchPage({ id: raw }: { id: string }) {
  await requireUser("manager", "admin");
  const id = Number(raw);
  if (!Number.isInteger(id)) notFound();
  const b = await getBatch(id);
  if (!b) notFound();
  return { b, today: istDate() };
}
