"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type CSSProperties } from "react";
import { closeSheet, useSheetOpen } from "@/components/sheet";

const TABS = [
  { href: "/", label: "Home" },
  { href: "/groups", label: "Groups" },
  { href: "/insights", label: "Insights" },
  { href: "/profile", label: "Profile" },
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
  const at = pathname === "/" ? 0 : pathname.startsWith("/groups") ? 1 : pathname === "/insights" ? 2 : /^\/(profile|recurring)/.test(pathname) ? 3 : -1;

  return (
    <nav
      aria-label="Main"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-30 px-5 pb-[calc(env(safe-area-inset-bottom)+1.25rem)]"
    >
      <div className="glass pointer-events-auto mx-auto flex max-w-[25.5rem] items-center rounded-full pr-[7px]">
        <div
          className={`segments flex-1 ${at === -1 ? "before:opacity-0" : ""}`}
          style={{ "--n": TABS.length, "--at": Math.max(at, 0), "--pad": "7px" } as CSSProperties}
        >
          {TABS.map((tab, i) => (
            <Link key={tab.href} href={tab.href} aria-current={at === i ? "page" : undefined} className="min-h-14 text-[15px] max-[350px]:text-[13px]">
              {tab.label}
            </Link>
          ))}
        </div>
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
          className="press flex size-14 shrink-0 items-center justify-center rounded-full bg-act text-on-act transition-[scale,rotate] duration-500 ease-(--spring)"
          style={{ rotate: open ? "135deg" : "0deg" }}
        >
          <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
        </Link>
      </div>
    </nav>
  );
}
