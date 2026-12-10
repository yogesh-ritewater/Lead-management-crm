"use client";

// Search box that updates the list as you type (after a short pause), without pressing Filter.
// The current list stays on screen while the new one loads; a small spinner shows it's working.
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

export function SearchBox({ className }: { className: string }) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const [value, setValue] = useState(params.get("q") ?? "");
  const [pending, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const onChange = (v: string) => {
    setValue(v);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const p = new URLSearchParams(params.toString());
      if (v.trim()) p.set("q", v.trim());
      else p.delete("q");
      p.delete("page");
      start(() => router.replace(`${path}?${p}`, { scroll: false }));
    }, 300);
  };

  return (
    <span className="relative">
      <input
        name="q"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Name, mobile or lead ID"
        autoComplete="off"
        className={className}
      />
      {pending && (
        <span
          aria-label="Searching"
          className="absolute right-2 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin rounded-full border-2 border-zinc-200 border-t-brand"
        />
      )}
    </span>
  );
}
