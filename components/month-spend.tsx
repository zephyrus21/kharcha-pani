import Link from "next/link";
import { Amount } from "@/components/amount";
import { Water } from "@/components/water";
import { formatPaise } from "@/lib/money";
import { waterLevel } from "@/lib/water";

// The month is a glass of water that rises towards the budget, or towards last month's total when there is none.
export function MonthSpend({
  monthName,
  totalPaise,
  lastMonthPaise,
  budgetPaise,
  daysLeft,
}: {
  monthName: string;
  totalPaise: number;
  lastMonthPaise: number;
  budgetPaise: number | null;
  daysLeft: number;
}) {
  const linePaise = budgetPaise ?? lastMonthPaise;
  const left = (budgetPaise ?? 0) - totalPaise;

  return (
    <section aria-label="This month" className="glass tumbler">
      <Water level={waterLevel(totalPaise, linePaise)} amount={totalPaise} />
      {linePaise > 0 && (
        <p className="last-month">
          {budgetPaise === null ? "Last month" : "Budget"} {formatPaise(linePaise)}
        </p>
      )}
      <div className="relative">
        <p className="text-[17px] font-medium">Spent in {monthName}</p>
        <Amount paise={totalPaise} />
        {budgetPaise === null ? (
          <Link href="/profile#budget" className="-my-2 inline-flex min-h-11 items-center text-[15.5px] font-semibold underline underline-offset-4">
            Set a monthly budget
          </Link>
        ) : (
          <p className="mt-0.5 text-[15.5px]">
            {left < 0 ? (
              <>
                <b>{formatPaise(-left)}</b> over budget
              </>
            ) : (
              <>
                <b>{formatPaise(left)}</b> left for {daysLeft === 1 ? "today" : `${daysLeft} days`}
              </>
            )}
          </p>
        )}
      </div>
    </section>
  );
}
