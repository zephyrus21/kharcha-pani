import { notFound } from "next/navigation";
import { removeRecurring, setRecurringPausedAction } from "@/app/actions/recurring";
import { ActionForm } from "@/components/action-form";
import { ExpenseForm } from "@/components/expense-form";
import { todayIST, type Frequency } from "@/lib/dates";
import { listGroupOptions } from "@/lib/groups";
import { paiseToRupeeString } from "@/lib/money";
import { recurringEnabled } from "@/lib/flags";
import { getRecurring } from "@/lib/recurring";
import { requireUser } from "@/lib/session";
import { getCategories } from "@/lib/user-categories";
import type { SplitType } from "@/lib/split";

const secondaryClass =
  "btn btn-quiet";
const dangerClass =
  "glass press flex min-h-13 w-full items-center justify-center rounded-full text-base font-semibold text-owe transition-[scale] duration-300 ease-(--spring)";

export default async function EditRecurringPage({ params }: { params: Promise<{ id: string }> }) {
  if (!recurringEnabled()) notFound();
  const user = await requireUser();
  const { id } = await params;
  const rule = await getRecurring(user.id, id);
  if (!rule) notFound();

  // A personal rule has no group field; a group rule gets the group's members for its split fields.
  const groups = rule.groupId ? await listGroupOptions(user.id) : [];
  const backHref = rule.groupId ? `/recurring?group=${rule.groupId}` : "/recurring";

  return (
    <ExpenseForm
      id={null}
      title="Edit repeating expense"
      today={todayIST()}
      currentUserId={user.id}
      groups={groups}
      categories={await getCategories(user.id)}
      initial={{
        amount: paiseToRupeeString(rule.amountPaise),
        category: rule.category,
        description: rule.description,
        spentOn: rule.nextDate,
      }}
      initialGroup={
        rule.groupId
          ? {
              groupId: rule.groupId,
              paidBy: rule.paidBy,
              splitType: rule.splitType as SplitType,
              splits: rule.splits,
            }
          : undefined
      }
      schedule={{
        ruleId: rule.id,
        frequency: rule.frequency as Frequency,
        endDate: rule.endDate ?? "",
      }}
      backHref={backHref}
      footer={
        <div className="flex flex-col gap-3">
          <ActionForm
            action={setRecurringPausedAction.bind(null, rule.id, !rule.paused)}
            label={rule.paused ? "Resume" : "Pause"}
            className={secondaryClass}
          />
          <ActionForm
            action={removeRecurring.bind(null, rule.id)}
            label="Delete repeating expense"
            confirmMessage="Stop this repeating expense? Expenses already added will stay."
            className={dangerClass}
          />
        </div>
      }
    />
  );
}
