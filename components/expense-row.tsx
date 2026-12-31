import Link from "next/link";
import type { ReactNode } from "react";

// A row that opens its expense, or plain text when it belongs to a group I was removed from.
export function ExpenseRow({ id, canOpen, className, children }: { id: string; canOpen: boolean; className: string; children: ReactNode }) {
  if (!canOpen) return <div className={className}>{children}</div>;
  return (
    <Link href={`/expenses/${id}`} className={className}>
      {children}
    </Link>
  );
}
