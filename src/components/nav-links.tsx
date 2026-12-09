"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Menu links on the navy bar; the current page sits on a lighter pill. */
export function NavLinks({ links }: { links: { href: string; label: string }[] }) {
  const path = usePathname();
  // Only the closest match is current: on /queue/all, "All my leads" is lit, not "My queue" as well.
  const current = links
    .filter((l) => path === l.href || path.startsWith(`${l.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
  return (
    <>
      {links.map((l) => {
        const on = l.href === current;
        return (
          <Link
            key={l.href}
            href={l.href}
            aria-current={on ? "page" : undefined}
            className={`relative whitespace-nowrap rounded-lg px-3 py-2 transition-colors ${
              on ? "bg-white/15 font-medium text-white" : "text-blue-100/85 hover:bg-white/10 hover:text-white"
            }`}
          >
            {l.label}
            
          </Link>
        );
      })}
    </>
  );
}
