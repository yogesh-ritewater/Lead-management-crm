import { useEffect, useState } from "react";
import { Link, usePathname } from "@/router";

/** Menu links on the navy bar; the current page sits on a lighter pill. */
export function NavLinks({ links }: { links: { href: string; label: string }[] }) {
  const path = usePathname();
  // The item just clicked lights up at once, while its page loads (the address only changes once it is ready).
  const [clicked, setClicked] = useState<string | null>(null);
  useEffect(() => setClicked(null), [path]);
  // Only the closest match is current: on /queue/all, "All my leads" is lit, not "My queue" as well.
  const current = clicked ?? links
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
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0 && l.href !== path) setClicked(l.href);
            }}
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
