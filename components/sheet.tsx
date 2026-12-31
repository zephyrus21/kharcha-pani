"use client";

import { usePathname, useRouter, useSelectedLayoutSegments } from "next/navigation";
import { useEffect, type ReactNode } from "react";

const SHEET_PATHS = /^\/(expenses\/new|groups\/[^/]+\/settle)$/;

// Next keeps the last sheet in its slot after moving to another address, so the address is checked too.
export function useSheetOpen() {
  const pathname = usePathname();
  const slot = useSelectedLayoutSegments("sheet");
  return slot.some((part) => part.startsWith("(.)")) && SHEET_PATHS.test(pathname);
}

export function SheetSlot({ children }: { children: ReactNode }) {
  return useSheetOpen() ? children : null;
}

// Slides the open sheet away, then goes back to the address of the screen beneath it.
export function closeSheet(back: () => void) {
  const layer = document.querySelector<HTMLElement>(".sheet-layer");
  if (!layer || layer.dataset.closing) return;
  layer.dataset.closing = "true";
  setTimeout(back, matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 280);
}

export function Sheet({ label, children }: { label: string; children: ReactNode }) {
  const router = useRouter();
  useEffect(() => {
    // The screen beneath can't be tapped or reached by keyboard while the sheet is open.
    const screen = document.getElementById("screen");
    screen?.setAttribute("inert", "");
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeSheet(router.back);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      screen?.removeAttribute("inert");
      document.removeEventListener("keydown", onKey);
    };
  }, [router]);

  return (
    <div className="sheet-layer">
      <div className="dim" aria-hidden="true" onClick={() => closeSheet(router.back)} />
      <div role="dialog" aria-label={label} className="glass sheet">
        {children}
      </div>
    </div>
  );
}
