"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CirclePlay, House, ListChecks, Route, WandSparkles, Wrench } from "lucide-react";

const links = [
  { href: "/", label: "Overview", icon: House },
  { href: "/traces/", label: "Traces", icon: Route },
  { href: "/checks/", label: "Checks", icon: ListChecks },
  { href: "/generate/", label: "Generate", icon: WandSparkles },
  { href: "/patch/", label: "Patch", icon: Wrench },
  { href: "/demo/", label: "Demo", icon: CirclePlay }
];

export function Nav() {
  const pathname = usePathname();
  return (
    <nav className="nav" aria-label="Main navigation">
      {links.map(({ href, label, icon: Icon }) => {
        const active =
          href === "/"
            ? pathname === "/"
            : pathname.startsWith(href.slice(0, -1)) || (href === "/traces/" && pathname.startsWith("/baseline"));
        return (
          <Link key={href} href={href} aria-current={active ? "page" : undefined} className={active ? "active" : ""}>
            <Icon size={16} aria-hidden="true" />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
