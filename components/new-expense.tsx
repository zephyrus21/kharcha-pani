import { ExpenseForm } from "@/components/expense-form";
import { toOwnCategories } from "@/lib/categories";
import { shiftMonth, todayIST } from "@/lib/dates";
import { recurringEnabled } from "@/lib/flags";
import { listGroupOptions } from "@/lib/groups";
import { getSpending } from "@/lib/insights";
import { requireUser } from "@/lib/session";
import { getCategories } from "@/lib/user-categories";

// Used by the full page and by the sheet that opens over other screens.
export async function NewExpense({ group, sheet }: { group?: string | string[]; sheet?: boolean }) {
  const user = await requireUser();
  const today = todayIST();
  const [groups, categories, spending] = await Promise.all([
    listGroupOptions(user.id),
    getCategories(user.id),
    getSpending(user.id, `${shiftMonth(today.slice(0, 7), -1)}-01`, today),
  ]);
  // The newest category used for each note, so the quick line can pick it again.
  const past = new Map(
    toOwnCategories(categories, spending)
      .reverse()
      .map((row) => [row.description.toLowerCase(), row.category]),
  );
  const preselectGroupId = typeof group === "string" && groups.some((g) => g.id === group && !g.closed) ? group : undefined;
  return (
    <ExpenseForm
      id={null}
      today={today}
      currentUserId={user.id}
      groups={groups.filter((g) => (!g.hidden && !g.closed) || g.id === preselectGroupId)}
      categories={categories}
      past={[...past]}
      preselectGroupId={preselectGroupId}
      schedule={recurringEnabled() ? {} : undefined}
      sheet={sheet}
    />
  );
}
