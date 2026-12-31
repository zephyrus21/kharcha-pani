import Link from "next/link";
import type { CSSProperties } from "react";
import { ExpenseRow } from "@/components/expense-row";
import { MonthSpend } from "@/components/month-spend";
import { dayLabel, parseMonth, shiftMonth } from "@/lib/dates";
import { categoryById } from "@/lib/categories";
import { getMonth } from "@/lib/expenses";
import { formatPaise } from "@/lib/money";
import { requireUser } from "@/lib/session";

function monthName(month: string, withYear: boolean) {
  return new Intl.DateTimeFormat("en-IN", {
    month: "long",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  }).format(new Date(`${month}-01T00:00:00Z`));
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string | string[] }>;
}) {
  const user = await requireUser();
  const { month: rawMonth } = await searchParams;
  const month = parseMonth(rawMonth);
  const [{ totalPaise, byCategory, items }, lastMonth] = await Promise.all([
    getMonth(user.id, month),
    getMonth(user.id, shiftMonth(month, -1)),
  ]);

  // Items arrive sorted by date, newest first, so consecutive rows share a group.
  const groups: { date: string; rows: typeof items }[] = [];
  for (const item of items) {
    const last = groups[groups.length - 1];
    if (last && last.date === item.spentOn) last.rows.push(item);
    else groups.push({ date: item.spentOn, rows: [item] });
  }

  const prev = shiftMonth(month, -1);
  const next = shiftMonth(month, 1);

  return (
    <main
      className="page flex flex-1 flex-col gap-4 px-5 pt-[46px] pb-30"
      style={{ "--from": "-24%" } as CSSProperties}
    >
      <nav aria-label="Month" className="flex items-center justify-between">
        <Link
          href={`/?month=${prev}`}
          aria-label="Previous month"
          className="press flex min-h-11 min-w-11 items-center justify-center rounded-full text-2xl text-ink"
        >
          ‹
        </Link>
        <span className="text-[17px] font-semibold" aria-current="date">
          {monthName(month, true)}
        </span>
        <Link
          href={`/?month=${next}`}
          aria-label="Next month"
          className="press flex min-h-11 min-w-11 items-center justify-center rounded-full text-2xl text-ink"
        >
          ›
        </Link>
      </nav>

      <MonthSpend
        key={month}
        monthName={monthName(month, false)}
        totalPaise={totalPaise}
        lastMonthPaise={lastMonth.totalPaise}
        byCategory={byCategory}
      />

      {items.length === 0 ? (
        <div className="glass flex flex-col items-start gap-4 rounded-[34px] p-6">
          <p className="text-base text-muted">No expenses this month.</p>
          <Link href="/expenses/new" className="btn">
            Add expense
          </Link>
        </div>
      ) : (
        groups.map((group) => (
          <section key={group.date} className="flex flex-col gap-3">
            <h2 className="day">{dayLabel(group.date)}</h2>
            <div className="glass pane flex flex-col">
              {group.rows.map((item) => {
                const c = categoryById(item.category);
                return (
                  <ExpenseRow key={item.id} id={item.id} canOpen={item.canOpen} className="row pour">
                    <span aria-hidden="true" className="icon">
                      {c.emoji}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate">{item.description || c.label}</span>
                      {item.groupId ? (
                        <small className="truncate">
                          {c.label}, {item.groupName}
                        </small>
                      ) : (
                        item.description && <small className="truncate">{c.label}</small>
                      )}
                    </span>
                    <b>{formatPaise(item.sharePaise)}</b>
                  </ExpenseRow>
                );
              })}
            </div>
          </section>
        ))
      )}
    </main>
  );
}
