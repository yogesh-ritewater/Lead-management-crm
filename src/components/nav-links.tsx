"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Menu links; the current page is underlined in brand blue. */
export function NavLinks({ links }: { links: { href: string; label: string }[] }) {
  const path = usePathname();
  return (
    <>
      {links.map((l) => {
        const on = path === l.href || path.startsWith(`${l.href}/`);
        return (
          <Link
            key={l.href}
            href={l.href}
            aria-current={on ? "page" : undefined}
            className={`relative whitespace-nowrap rounded-md px-3 py-2 transition-colors ${
              on ? "bg-white/10 font-medium text-white" : "text-blue-100/80 hover:bg-white/5 hover:text-white"
            }`}
          >
            {l.label}
            {on && <span className="absolute inset-x-3 bottom-0.5 h-0.5 rounded-full bg-brand" />}
          </Link>
        );
      })}
    </>
  );
}
