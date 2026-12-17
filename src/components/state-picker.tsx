import { useRouter } from "@/router";
import { useTransition } from "react";
import { chooseState } from "./state-actions";

/** State switch on the navy bar: every page then shows only that state's leads and districts. */
export function StatePicker({ states, current }: { states: { id: number; name: string }[]; current: number | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <label className="flex shrink-0 items-center gap-2 text-xs text-blue-100">
      <span className="hidden md:inline">State</span>
      <select
        aria-label="State"
        value={current ?? "all"}
        disabled={pending}
        onChange={(e) =>
          start(async () => {
            await chooseState(e.target.value);
            router.refresh();
          })
        }
        // A white field like the app's other dropdowns (globals.css paints every select white).
        className="rounded-lg border border-white/25 px-2 py-1.5 text-sm font-medium text-navy disabled:opacity-60 max-md:max-w-28 max-md:px-1 max-md:py-1 max-md:text-xs"
      >
        <option value="all">All states</option>
        {states.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
    </label>
  );
}
