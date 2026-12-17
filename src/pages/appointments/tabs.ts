// Browser-safe copies from @/lib/appointments/service (that module imports the database).
export const APPT_TABS = [
  { key: "export", label: "To export" },
  { key: "upcoming", label: "Upcoming" },
  { key: "changed", label: "Changed after export" },
  { key: "files", label: "Export files" },
] as const;
export type ApptTab = (typeof APPT_TABS)[number]["key"];
/** The tabs shown on the page. "Changed after export" and "Export files" are hidden (their links still work). */
export const SHOWN_TABS = APPT_TABS.filter((t) => t.key === "export" || t.key === "upcoming");

/** Booked, Confirmed, Rescheduled, Exported to SolarOps or Cancelled. */
export function apptLabel(a: { status: string; exportedAt: Date | null; confirmedAt: Date | null }) {
  if (a.status === "cancelled") return "Cancelled";
  if (a.status === "rescheduled") return "Rescheduled";
  if (a.exportedAt) return "Exported to SolarOps";
  if (a.status === "confirmed" || a.confirmedAt) return "Confirmed";
  return "Booked";
}
