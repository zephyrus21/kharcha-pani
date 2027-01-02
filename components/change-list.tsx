import Link from "next/link";
import { findCategory, type Category } from "@/lib/categories";
import { momentIST } from "@/lib/dates";
import { describeChange, type getChanges } from "@/lib/history";
import { formatPaise } from "@/lib/money";

type Change = Awaited<ReturnType<typeof getChanges>>[number];

// With `linked`, each line names its expense and opens it, if it is still there.
export function ChangeList({ changes, userId, categories, linked = false }: { changes: Change[]; userId: string; categories: Category[]; linked?: boolean }) {
  return (
    <ul className="glass pane flex flex-col">
      {changes.map(({ id, expenseId, byId, before, after, createdAt, exists, names }) => {
        const nameOf = (person: string) => (person === userId ? "You" : (names[person] ?? "Member"));
        const categoryOf = (category: string) => findCategory(categories, category).label;
        const note = before.description || categoryOf(before.category);
        return (
          <li key={id} className="flex flex-col gap-1 py-3.5">
            <p className="break-words">
              <b>{nameOf(byId)}</b> {after ? "changed" : "deleted"}{" "}
              {linked && exists ? (
                <Link href={`/expenses/${expenseId}`} className="font-semibold underline underline-offset-4">
                  {note}
                </Link>
              ) : linked || !after ? (
                <b>{note}</b>
              ) : (
                "this expense"
              )}
            </p>
            {(after ? describeChange(before, after, nameOf, categoryOf) : [`It was ${formatPaise(before.amountPaise)}, paid by ${nameOf(before.paidBy)}`]).map((line) => (
              <p key={line} className="text-[15px] break-words">
                {line}
              </p>
            ))}
            <p className="note">{momentIST(createdAt)}</p>
          </li>
        );
      })}
    </ul>
  );
}
