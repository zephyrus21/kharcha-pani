import Link from "next/link";
import { BudgetBar } from "@/components/budget-bar";
import { CategoryList } from "@/components/category-list";
import { getOwnDetails } from "@/lib/accounts";
import { toOwnCategories } from "@/lib/categories";
import { monthName, monthRange, todayIST } from "@/lib/dates";
import { daysBefore } from "@/lib/home";
import { getSpending } from "@/lib/insights";
import { formatPaise } from "@/lib/money";
import { requireUser } from "@/lib/session";
import { getCategories } from "@/lib/user-categories";

export default async function CategoriesPage() {
  const user = await requireUser();
  const month = todayIST().slice(0, 7);
  const { from, to } = monthRange(month);
  const [spending, categories, { monthlyBudgetPaise }] = await Promise.all([
    getSpending(user.id, from, daysBefore(to, 1)),
    getCategories(user.id),
    getOwnDetails(user.id),
  ]);
  const rows = toOwnCategories(categories, spending);
  const active = categories.filter((c) => c.state === "active");
  const planned = active.reduce((sum, c) => sum + (c.budgetPaise ?? 0), 0);

  return (
    <CategoryList
      items={active.map((c) => ({
        ...c,
        paise: rows.reduce((sum, row) => (row.category === c.id ? sum + row.sharePaise : sum), 0),
      }))}
    >
      <section aria-label="Planned" className="glass rounded-[30px] p-5">
        <p className="note">Planned for {monthName(month, false)}</p>
        {planned === 0 ? (
          <p>No budgets yet. Tap a category to set one.</p>
        ) : (
          <p className="flex flex-wrap items-baseline gap-x-1.5">
            <b className="text-[26px] tabular-nums">{formatPaise(planned)}</b>
            {monthlyBudgetPaise !== null && <span>of your {formatPaise(monthlyBudgetPaise)} budget</span>}
          </p>
        )}
        {planned > 0 && monthlyBudgetPaise !== null && (
          <div className="mt-2">
            <BudgetBar paise={planned} budgetPaise={monthlyBudgetPaise} />
          </div>
        )}
        {monthlyBudgetPaise === null && (
          <Link href="/profile#budget" className="-mb-2 inline-flex min-h-11 items-center font-semibold underline underline-offset-4">
            Set a budget for the whole month
          </Link>
        )}
      </section>
    </CategoryList>
  );
}
