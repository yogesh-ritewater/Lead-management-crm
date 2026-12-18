// Call outcome rules (spec §5). Pure: no database, so it can be used by the form and the server.
import { addWorkDays, istDayStart } from "@/lib/day";

export type Outcome =
  | "No answer"
  | "Busy"
  | "Switched off"
  | "Call back later"
  | "Interested"
  | "Appointment booked"
  | "Not interested"
  | "Already installed"
  | "Not eligible"
  | "Wrong number"
  | "Confirmed"
  | "Rescheduled"
  | "Cancelled";

export type Need = "date" | "appointment" | "reason" | "installer";

export type OutcomeRule = {
  outcome: Outcome;
  label: string;
  status: "In progress" | "Callback scheduled" | "Appointment booked" | "Not interested" | "Already installed" | "Not eligible" | "Wrong number" | null; // null = unchanged
  need?: Need;
  reasonList?: string; // lookup_values.list
  defaultDays?: number; // default callback date, in working days
};

export const UNANSWERED: Outcome[] = ["No answer", "Busy", "Switched off"];

/**
 * How many unanswered calls in a row (No answer, Busy, Switched off: status "In progress") a lead gets in a
 * telecaller's list. The last of them closes it as "Unreachable": it leaves her list; a manager can reopen it.
 */
export const MAX_UNANSWERED = 3;

const unanswered: OutcomeRule[] = [
  { outcome: "No answer", label: "No answer", status: "In progress" },
  { outcome: "Busy", label: "Busy", status: "In progress" },
  { outcome: "Switched off", label: "Switched off / out of network", status: "In progress" },
];

/** Outcomes on a normal call. */
export const CALL_OUTCOMES: OutcomeRule[] = [
  ...unanswered,
  { outcome: "Call back later", label: "Call back later", status: "Callback scheduled", need: "date", defaultDays: 1 },
  { outcome: "Interested", label: "Interested — send WhatsApp details", status: "Callback scheduled", need: "date", defaultDays: 2 },
  { outcome: "Appointment booked", label: "Appointment booked", status: "Appointment booked", need: "appointment" },
  { outcome: "Not interested", label: "Not interested", status: "Not interested", need: "reason", reasonList: "outcome_reason_not_interested" },
  { outcome: "Already installed", label: "Already installed", status: "Already installed", need: "installer" },
  { outcome: "Not eligible", label: "Not eligible", status: "Not eligible", need: "reason", reasonList: "outcome_reason_not_eligible" },
  { outcome: "Wrong number", label: "Wrong number / invalid", status: "Wrong number" },
];

/** Outcomes on the "confirm tomorrow's appointment" call (spec §5 rules). Unanswered keeps the appointment as it is. */
export const CONFIRM_OUTCOMES: OutcomeRule[] = [
  { outcome: "Confirmed", label: "Confirmed", status: null },
  { outcome: "Rescheduled", label: "Rescheduled (new date / slot)", status: null, need: "appointment" },
  { outcome: "Cancelled", label: "Cancelled — call back later", status: "Callback scheduled", need: "date", defaultDays: 2 },
  ...unanswered.map((u) => ({ ...u, status: null })),
];

export const ALL_RULES = [...CALL_OUTCOMES, ...CONFIRM_OUTCOMES];
export const ruleFor = (o: string, confirm: boolean) => (confirm ? CONFIRM_OUTCOMES : CALL_OUTCOMES).find((r) => r.outcome === o);

/** A time of day in IST on a given calendar day. */
export function atIst(day: string, hhmm = "10:00"): Date {
  const [h, m] = hhmm.split(":").map(Number);
  return new Date(istDayStart(day).getTime() + (h * 60 + m) * 60000);
}

/**
 * Next call after an unanswered call: next working day; from the 4th attempt, 3 working days later.
 * `attempts` is the count including this call.
 */
export function autoNextCall(today: string, attempts: number): Date {
  return atIst(addWorkDays(today, attempts >= 4 ? 3 : 1));
}

/** Closing statuses: the lead leaves every list. */
export const CLOSED = ["Not interested", "Already installed", "Not eligible", "Unreachable", "Wrong number", "Duplicate"];
