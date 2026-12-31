import Link from "next/link";
import type { CSSProperties } from "react";
import { AddAgain } from "@/components/add-again";
import { Avatar } from "@/components/avatar";
import { BudgetList } from "@/components/budget-list";
import { ExpenseRow } from "@/components/expense-row";
import { MonthSpend } from "@/components/month-spend";
import { getOwnDetails } from "@/lib/accounts";
import { budgetUse, findCategory, toOwnCategories } from "@/lib/categories";
import { monthName, monthRange, shiftMonth, shortDate, todayIST } from "@/lib/dates";
import { daysBefore, getFrequent, getLatest, getMyDebts, pickTip } from "@/lib/home";
import { getSpending, parsePeriod, summarise } from "@/lib/insights";
import { reminderMessage, whatsappUrl } from "@/lib/invite";
import { formatPaise } from "@/lib/money";
import { requestOrigin } from "@/lib/origin";
import { requireUser } from "@/lib/session";
import { getCategories } from "@/lib/user-categories";

const MAX_PEOPLE = 4;

// Home is about now: how the month is going, who to settle with, and adding things fast. Insights looks back.
export default async function HomePage() {
  const user = await requireUser();
  const today = todayIST();
  const month = today.slice(0, 7);
  const lastMonth = shiftMonth(month, -1);
  const categoriesLoad = getCategories(user.id);
  // All of last month and this one, so later dates this month count too.
  const [spending, { monthlyBudgetPaise }, frequent, debts, latest, origin, categories] = await Promise.all([
    getSpending(user.id, `${lastMonth}-01`, daysBefore(monthRange(month).to, 1)),
    getOwnDetails(user.id),
    categoriesLoad.then((list) => getFrequent(user.id, today, list.filter((c) => c.state === "active").map((c) => c.id))),
    getMyDebts(user.id),
    getLatest(user.id),
    requestOrigin(),
    categoriesLoad,
  ]);
  const rows = toOwnCategories(categories, spending);

  const total = (list: { sharePaise: number }[]) => list.reduce((sum, row) => sum + row.sharePaise, 0);
  const thisMonth = rows.filter((row) => row.spentOn.startsWith(month));
  const totalPaise = total(thisMonth);
  // Budgets that are at least 80% used, fullest first.
  const watch = budgetUse(categories, thisMonth).filter((c) => c.paise * 10 >= c.budgetPaise * 8);
  const again = frequent.map((item) => ({ ...item, emoji: findCategory(categories, item.category).emoji }));
  const daysLeft = (Date.parse(monthRange(month).to) - Date.parse(today)) / 86_400_000;
  const tip = pickTip(summarise(rows, parsePeriod({}, today), "", "").byCategory, today);
  const debtTotal = (iOwe: boolean) => debts.filter((d) => d.iOwe === iOwe).reduce((sum, d) => sum + d.paise, 0);

  const when = (date: string) =>
    date === today ? "Today" : date === daysBefore(today, 1) ? "Yesterday" : shortDate(date);

  return (
    <main
      className="page flex flex-1 flex-col gap-5 px-5 pt-2 pb-30"
      style={{ "--from": "-24%" } as CSSProperties}
    >
      <h1 className="sr-only">Home</h1>
      <div className="-mb-2">
        <p className="truncate px-1 text-[22px] leading-8 font-bold">Hi, {user.name.trim().split(/\s+/)[0]}</p>
        <p className="day text-muted">
          {new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(today))}
        </p>
      </div>

      <MonthSpend
        monthName={monthName(month, false)}
        totalPaise={totalPaise}
        lastMonthPaise={total(rows.filter((row) => row.spentOn.startsWith(lastMonth)))}
        budgetPaise={monthlyBudgetPaise}
        daysLeft={daysLeft}
      />

      {watch.length > 0 && (
        <section aria-labelledby="budgets-heading" className="flex flex-col gap-1">
          <div className="flex min-h-11 items-center justify-between">
            <h2 id="budgets-heading" className="day">
              Budgets to watch
            </h2>
            <Link href="/categories" className="flex min-h-11 items-center px-1 font-semibold">
              All
            </Link>
          </div>
          <BudgetList items={watch} />
        </section>
      )}

      {again.length > 0 && <AddAgain items={again} />}

      {debts.length > 0 && (
        <section aria-labelledby="people-heading" className="flex flex-col gap-2.5">
          <h2 id="people-heading" className="day">
            Between you and friends
          </h2>
          <div className="grid grid-cols-2 gap-2.5">
            {[true, false].map((iOwe) => (
              <p key={String(iOwe)} className="glass rounded-[24px] px-[18px] py-3">
                <span className="note">{iOwe ? "You owe" : "You are owed"}</span>
                <b
                  style={{ fontSize: `min(24px, ${52 / formatPaise(debtTotal(iOwe)).length}vw)` }}
                  className={`leading-tight tabular-nums ${debtTotal(iOwe) === 0 ? "" : iOwe ? "text-owe" : "text-owed"}`}
                >
                  {formatPaise(debtTotal(iOwe))}
                </b>
              </p>
            ))}
          </div>
          <ul className="glass pane flex flex-col">
            {debts.slice(0, MAX_PEOPLE).map((debt) => (
              <li key={`${debt.groupId} ${debt.from} ${debt.to}`} className="debt">
                <Avatar name={debt.name} image={null} size="sm" />
                <p className="min-w-0 flex-1">
                  <span className="block truncate">{debt.name}</span>
                  <span className="note truncate">
                    {debt.iOwe ? "You owe" : "Owes you"}, {debt.groupName}
                  </span>
                </p>
                <b className={debt.iOwe ? "text-owe" : "text-owed"}>{formatPaise(debt.paise)}</b>
                {debt.iOwe ? (
                  <Link
                    href={`/groups/${debt.groupId}/settle?from=${debt.from}&to=${debt.to}`}
                    scroll={false}
                    aria-label={`Settle with ${debt.name}`}
                    className="btn btn-small shrink-0 px-4!"
                  >
                    Settle
                  </Link>
                ) : (
                  <a
                    href={whatsappUrl(
                      reminderMessage({
                        name: debt.name,
                        paise: debt.paise,
                        groupName: debt.groupName,
                        url: `${origin}/groups/${debt.groupId}`,
                      }),
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Remind ${debt.name} on WhatsApp`}
                    className="btn btn-small btn-quiet shrink-0 px-4!"
                  >
                    Remind
                  </a>
                )}
              </li>
            ))}
          </ul>
          {debts.length > MAX_PEOPLE && (
            <Link href="/groups" className="flex min-h-11 items-center self-end px-1 font-semibold">
              {debts.length - MAX_PEOPLE} more in Groups
            </Link>
          )}
        </section>
      )}

      {tip && (
        <Link
          href={`/insights?category=${tip.category}`}
          className="glass press flex items-center gap-3 rounded-[26px] px-4 py-3"
        >
          <span aria-hidden="true" className="icon">
            {findCategory(categories, tip.category).emoji}
          </span>
          <span className="min-w-0 flex-1 text-[15.5px] leading-snug">
            <b>
              {findCategory(categories, tip.category).label} is up {tip.percent.toLocaleString("en-IN")}%
            </b>{" "}
            on the same days last month, {formatPaise(tip.risePaise)} more.
          </span>
          <span className="font-semibold">Look</span>
        </Link>
      )}

      <section aria-labelledby="latest-heading" className="flex flex-col gap-1">
        <div className="flex min-h-11 items-center justify-between">
          <h2 id="latest-heading" className="day">
            Latest
          </h2>
          <Link href="/expenses" className="flex min-h-11 items-center px-1 font-semibold">
            See all
          </Link>
        </div>
        {latest.length === 0 ? (
          <div className="glass flex flex-col items-start gap-4 rounded-[34px] p-6">
            <p className="text-base text-muted">No expenses yet.</p>
            <Link href="/expenses/new" className="btn">
              Add expense
            </Link>
          </div>
        ) : (
          <div className="glass pane flex flex-col">
            {latest.map((item) => {
              if (item.kind === "payment") {
                return (
                  <div key={item.id} className="row">
                    <span aria-hidden="true" className="icon">
                      ₹
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate">{item.fromMe ? `You paid ${item.receiver}` : `${item.sender} paid you`}</span>
                      <small className="truncate">
                        {when(item.date)}, {item.groupName}
                      </small>
                    </span>
                    <b>{formatPaise(item.paise)}</b>
                  </div>
                );
              }
              const c = findCategory(categories, item.category);
              return (
                <ExpenseRow key={item.id} id={item.id} canOpen={item.canOpen} className="row pour">
                  <span aria-hidden="true" className="icon">
                    {c.emoji}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate">{item.description || c.label}</span>
                    <small className="truncate">
                      {when(item.date)}, {item.forOthers && "paid for others, "}
                      {item.addedBy && `${item.addedBy} in `}
                      {item.groupName ?? c.label}
                    </small>
                  </span>
                  <b>{formatPaise(item.paise)}</b>
                </ExpenseRow>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
}
