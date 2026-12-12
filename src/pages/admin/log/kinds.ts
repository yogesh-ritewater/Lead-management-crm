// Browser-safe copy of the Activity log kinds from @/lib/admin/log (that module imports the database).
export const LOG_KINDS = [
  { key: "call", label: "Call saved" },
  { key: "assigned", label: "Assigned" },
  { key: "status_changed", label: "Status changed" },
  { key: "edited", label: "Edited" },
  { key: "created", label: "Lead added" },
  { key: "marked_done", label: "Marked done" },
  { key: "reopened", label: "Reopened" },
  { key: "reappeared", label: "Came in again" },
  { key: "import", label: "Import" },
  { key: "export", label: "SolarOps export" },
] as const;
