import { notFound } from "next/navigation";
import { ExpenseForm } from "@/components/expense-form";
import { todayIST } from "@/lib/dates";
import { getGroupExpense, getPersonalExpense } from "@/lib/expenses";
import { listGroupOptions } from "@/lib/groups";
import { paiseToRupeeString } from "@/lib/money";
import { requireUser } from "@/lib/session";
import type { SplitType } from "@/lib/split";

export default async function EditExpensePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;

  const [group, groups] = await Promise.all([getGroupExpense(user.id, id), listGroupOptions(user.id)]);
  if (group) {
    return (
      <ExpenseForm
        id={id}
        today={todayIST()}
        currentUserId={user.id}
        groups={groups}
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
      initial={{
        amount: paiseToRupeeString(row.amountPaise),
        category: row.category,
        description: row.description,
        spentOn: row.spentOn,
      }}
    />
  );
}
