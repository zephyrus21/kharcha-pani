import Link from "next/link";
import { notFound } from "next/navigation";
import { ExpenseForm } from "@/components/expense-form";
import { findCategory } from "@/lib/categories";
import { fullDate, todayIST } from "@/lib/dates";
import { getGroupExpense, getPersonalExpense } from "@/lib/expenses";
import { listGroupOptions } from "@/lib/groups";
import { formatPaise, paiseToRupeeString } from "@/lib/money";
import { requireUser } from "@/lib/session";
import { getCategories } from "@/lib/user-categories";
import type { SplitType } from "@/lib/split";

export default async function EditExpensePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;

  const [group, groups, categories] = await Promise.all([
    getGroupExpense(user.id, id),
    listGroupOptions(user.id),
    getCategories(user.id),
  ]);
  if (group) {
    const members = groups.find((g) => g.id === group.groupId)?.members.map((m) => m.id) ?? [];
    // Someone in it was removed from the group, so it can only be read (see changeableGroup).
    if (![group.paidBy, ...group.splits.map((s) => s.userId)].every((person) => members.includes(person))) {
      const c = findCategory(categories, group.category);
      return (
        <main className="page flex flex-1 flex-col gap-4 px-5 pt-4 pb-6">
          <header className="flex items-center gap-2 px-1">
            <Link href={`/groups/${group.groupId}`} className="flex min-h-11 items-center pr-3 text-base font-semibold text-ink">
              ← Back
            </Link>
            <h1 className="text-xl font-bold">Expense</h1>
          </header>
          <section className="glass flex flex-col gap-2 rounded-[34px] p-5">
            <p className="text-lg font-bold break-words">{group.description || c.label}</p>
            <p className="text-[34px] font-bold tabular-nums">{formatPaise(group.amountPaise)}</p>
            <p className="note">
              {c.emoji} {c.label}, {fullDate(group.spentOn)}
            </p>
          </section>
          <p className="px-1 text-muted">
            Someone in this expense was removed from the group, so it can&apos;t be changed or deleted. To change it,
            invite them back first.
          </p>
        </main>
      );
    }
    return (
      <ExpenseForm
        id={id}
        today={todayIST()}
        currentUserId={user.id}
        groups={groups}
        categories={categories}
        initial={{
          amount: paiseToRupeeString(group.amountPaise),
          category: group.category,
          description: group.description,
          spentOn: group.spentOn,
        }}
        initialGroup={{
          groupId: group.groupId ?? "",
          paidBy: group.paidBy,
          splitType: group.splitType as SplitType,
          splits: group.splits,
        }}
      />
    );
  }

  const row = await getPersonalExpense(user.id, id);
  if (!row) notFound();

  return (
    <ExpenseForm
      id={id}
      today={todayIST()}
      currentUserId={user.id}
      groups={[]}
      categories={categories}
      backHref={`/expenses?month=${row.spentOn.slice(0, 7)}`}
      initial={{
        amount: paiseToRupeeString(row.amountPaise),
        category: row.category,
        description: row.description,
        spentOn: row.spentOn,
      }}
    />
  );
}
