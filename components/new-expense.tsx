import { ExpenseForm } from "@/components/expense-form";
import { todayIST } from "@/lib/dates";
import { recurringEnabled } from "@/lib/flags";
import { listGroupOptions } from "@/lib/groups";
import { requireUser } from "@/lib/session";

// Used by the full page and by the sheet that opens over other screens.
export async function NewExpense({ group, sheet }: { group?: string | string[]; sheet?: boolean }) {
  const user = await requireUser();
  const groups = await listGroupOptions(user.id);
  const preselectGroupId = typeof group === "string" && groups.some((g) => g.id === group) ? group : undefined;
  return (
    <ExpenseForm
      id={null}
      today={todayIST()}
      currentUserId={user.id}
      groups={groups}
      preselectGroupId={preselectGroupId}
      schedule={recurringEnabled() ? {} : undefined}
      sheet={sheet}
    />
  );
}
