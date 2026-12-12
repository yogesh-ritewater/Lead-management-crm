// The browser-safe part of ./filters.ts (no database code): the status list and the search type, used by the page.

export const STATUSES = [
  "New",
  "In progress",
  "Callback scheduled",
  "Appointment booked",
  "Exported to SolarOps",
  "Not interested",
  "Already installed",
  "Not eligible",
  "Unreachable",
  "Wrong number",
  "Duplicate",
] as const;
export type Status = (typeof STATUSES)[number];

export type LeadsSearch = {
  tab?: string;
  q?: string;
  source?: string;
  district?: string;
  batch?: string;
  status?: string;
  owner?: string;
  from?: string;
  to?: string;
  page?: string;
};
