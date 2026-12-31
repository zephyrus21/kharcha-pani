import type { ReactNode } from "react";
import { AppHeader } from "@/components/app-header";
import { BottomNav } from "@/components/bottom-nav";
import { SheetSlot } from "@/components/sheet";

export default function AppLayout({ children, sheet }: { children: ReactNode; sheet: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-dvh max-w-[28rem] flex-col">
      <div id="screen" className="screen flex flex-1 flex-col">
        <AppHeader />
        {children}
      </div>
      <SheetSlot>{sheet}</SheetSlot>
      <BottomNav />
    </div>
  );
}
