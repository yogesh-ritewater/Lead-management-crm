import type { SyncResult } from "@/lib/gsheet/sync";

/** What happened to the Google Sheet after an import. Nothing is shown when the sync is not set up. */
export function SheetSyncNote({ sheet }: { sheet: SyncResult | null }) {
  if (!sheet) return null;
  if (!sheet.ok)
    return (
      <p role="alert" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
        The leads are saved, but they were <b>not added to the Google Sheet</b>: {sheet.error} Use &quot;Add to sheet&quot; under
        Recent imports on Import leads to try again.
      </p>
    );
  return (
    <p role="status" className="rounded-md border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800">
      Google Sheet: added <b>{sheet.written.toLocaleString("en-IN")}</b> leads ({sheet.rows})
      {sheet.alreadyInSheet ? `; ${sheet.alreadyInSheet.toLocaleString("en-IN")} were already in the sheet` : ""}.
    </p>
  );
}
