import Link from "next/link";
import { ExpenseDays } from "@/components/expense-days";
import { monthName, parseMonth, shiftMonth } from "@/lib/dates";
import { getMonth } from "@/lib/expenses";
import { formatPaise } from "@/lib/money";
import { requireUser } from "@/lib/session";
import { getCategories } from "@/lib/user-categories";

export default async function ExpensesPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string | string[] }>;
}) {
  const user = await requireUser();
  const { month: rawMonth } = await searchParams;
  const month = parseMonth(rawMonth);
  const [{ totalPaise, items }, categories] = await Promise.all([getMonth(user.id, month), getCategories(user.id)]);

  const prev = shiftMonth(month, -1);
  const next = shiftMonth(month, 1);

  return (
    <main className="page flex flex-1 flex-col gap-4 px-5 pt-[46px] pb-30">
      <h1 className="sr-only">All expenses</h1>
      <nav aria-label="Month" className="flex items-center justify-between">
        <Link
          href={`/expenses?month=${prev}`}
          aria-label="Previous month"
          className="press flex min-h-11 min-w-11 items-center justify-center rounded-full text-2xl text-ink"
        >
          ‹
        </Link>
        <span className="text-[17px] font-semibold" aria-current="date">
          {monthName(month, true)}
        </span>
        <Link
          href={`/expenses?month=${next}`}
          aria-label="Next month"
          className="press flex min-h-11 min-w-11 items-center justify-center rounded-full text-2xl text-ink"
        >
          ›
        </Link>
      </nav>

      <p className="text-center">
        Total <b className="tabular-nums">{formatPaise(totalPaise)}</b>
      </p>

      {items.length === 0 ? (
        <div className="glass flex flex-col items-start gap-4 rounded-[34px] p-6">
          <p className="text-base text-muted">No expenses this month.</p>
          <Link href="/expenses/new" className="btn">
            Add expense
          </Link>
        </div>
      ) : (
        <ExpenseDays items={items} categories={categories} />
      )}
    </main>
  );
}
