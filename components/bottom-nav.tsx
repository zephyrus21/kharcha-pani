"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type CSSProperties } from "react";
import { closeSheet, useSheetOpen } from "@/components/sheet";

// The add button sits between the second and third tab, so places count it too.
const TABS = [
  { href: "/", label: "Home", place: 0, icon: "M4 10.5 12 4l8 6.5V19a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19zM9.5 20.5V14h5v6.5" },
  { href: "/groups", label: "Groups", place: 1, icon: "M9 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M2.5 20a6.5 6.5 0 0 1 13 0M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.3a6.5 6.5 0 0 1 3.5 5.7" },
  { href: "/insights", label: "Insights", place: 3, icon: "M5 20v-7M12 20V4M19 20V9" },
  { href: "/profile", label: "Profile", place: 4, icon: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4.5 20.5a7.5 7.5 0 0 1 15 0" },
];

export function BottomNav() {
  const current = usePathname();
  const router = useRouter();
  // While a sheet is open the address is the sheet's, so the bar keeps showing the screen beneath it.
  const open = useSheetOpen();
  const [beneath, setBeneath] = useState(current);
  if (!open && beneath !== current) setBeneath(current);
  const pathname = open ? beneath : current;
  // Form pages hide the bar so the sticky Save button is never covered. They have a back link.
  if (pathname.startsWith("/expenses/") || pathname.startsWith("/groups/new")) return null;
  if (/^\/groups\/[0-9a-f-]{36}\/settle$/i.test(pathname)) return null;
  if (/^\/recurring\/[^/]+$/.test(pathname)) return null;

  // On a group page, + starts an expense in that group.
  const groupId = /^\/groups\/([0-9a-f-]{36})(\/settings)?$/i.exec(pathname)?.[1];
  const addHref = groupId ? `/expenses/new?group=${groupId}` : "/expenses/new";

  // Repeating expenses are reached from Profile.
  const at = pathname === "/" || pathname === "/expenses" ? 0 : pathname.startsWith("/groups") ? 1 : pathname === "/insights" ? 3 : /^\/(profile|recurring|categories)/.test(pathname) ? 4 : -1;

  const tab = ({ href, label, place, icon }: (typeof TABS)[number]) => (
    <Link
      key={href}
      href={href}
      aria-current={at === place ? "page" : undefined}
      className="min-h-14 flex-col gap-0.5 text-xs"
    >
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={icon} />
      </svg>
      {label}
    </Link>
  );

  return (
    <nav
      aria-label="Main"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-30 px-5 pb-[calc(env(safe-area-inset-bottom)+1.25rem)]"
    >
      <div
        className={`glass segments pointer-events-auto mx-auto max-w-[25.5rem] ${at === -1 ? "before:opacity-0" : ""}`}
        style={{ "--n": 5, "--at": Math.max(at, 0), "--pad": "7px" } as CSSProperties}
      >
        {TABS.slice(0, 2).map(tab)}
        <Link
          href={addHref}
          scroll={false}
          role={open ? "button" : undefined}
          aria-label={open ? "Close" : "Add expense"}
          onClick={(e) => {
            if (!open) return;
            e.preventDefault();
            closeSheet(router.back);
          }}
          className="press size-14 justify-self-center bg-act text-on-act transition-[scale,rotate] duration-500 ease-(--spring)"
          style={{ rotate: open ? "135deg" : "0deg" }}
        >
          <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
        </Link>
        {TABS.slice(2).map(tab)}
      </div>
    </nav>
  );
}
