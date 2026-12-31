import type { ReactNode } from "react";
import { Sheet } from "@/components/sheet";

// The sheet is in the layout so it opens at once and stays put while its contents load.
export default function NewExpenseSheetLayout({ children }: { children: ReactNode }) {
  return <Sheet label="New expense">{children}</Sheet>;
}
