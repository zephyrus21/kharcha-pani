import type { ReactNode } from "react";
import { Sheet } from "@/components/sheet";

// The sheet is in the layout so it opens at once and stays put while its contents load.
export default function SettleSheetLayout({ children }: { children: ReactNode }) {
  return <Sheet label="Settle up">{children}</Sheet>;
}
