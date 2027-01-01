import Link from "next/link";
import { removeIncomeAction, stopIncomeAction } from "@/app/actions/income";
import { ActionForm } from "@/components/action-form";
import { IncomeForm } from "@/components/income-form";
import { monthName, todayIST } from "@/lib/dates";
import { getIncome, getSavings, type Income } from "@/lib/income";
import { formatPaise } from "@/lib/money";
import { requireUser } from "@/lib/session";

function when({ fromMonth, untilMonth }: Income) {
  const from = monthName(fromMonth, true);
  if (untilMonth === null) return `Every month from ${from}`;
  return untilMonth === fromMonth ? from : `${from} to ${monthName(untilMonth, true)}`;
}

export default async function SavingsPage() {
  const user = await requireUser();
  const thisMonth = todayIST().slice(0, 7);
  const income = await getIncome(user.id);
  const months = await getSavings(user.id, income, thisMonth);

  return (
    <main className="page flex flex-1 flex-col gap-4 px-5 pb-30">
      <header className="flex items-center gap-2 px-1">
        <Link href="/insights" className="flex min-h-11 items-center pr-3 text-base font-semibold text-ink">
          ← Back
        </Link>
        <h1 className="text-xl font-bold">Income and savings</h1>
      </header>

      {months.length > 0 && (
        <section aria-label="Month by month" className="glass pane flex flex-col">
          {months.map(({ month, incomePaise, spentPaise }) => {
            const saved = incomePaise - spentPaise;
            return (
              <div key={month} className="flex items-center justify-between gap-3 border-line py-3 not-first:border-t">
                <p className="min-w-0">
                  <span className="block font-semibold">
                    {monthName(month, true)}
                    {month === thisMonth && " so far"}
                  </span>
                  <span className="note">
                    {formatPaise(incomePaise)} in, {formatPaise(spentPaise)} spent
                  </span>
                </p>
                <p className="shrink-0 text-right">
                  <b className={`block text-[19px] tabular-nums ${saved < 0 ? "text-owe" : "text-owed"}`}>{formatPaise(Math.abs(saved))}</b>
                  <span className="note">{saved < 0 ? "overspent" : "saved"}</span>
                </p>
              </div>
            );
          })}
        </section>
      )}

      {income.length > 0 && (
        <section aria-labelledby="income-heading" className="flex flex-col gap-2">
          <h2 id="income-heading" className="day">
            Your income
          </h2>
          <ul className="glass pane flex flex-col">
            {income.map((row) => (
              <li key={row.id} className="border-line pt-3 pb-1 not-first:border-t">
                <p className="flex justify-between gap-3">
                  <span className="min-w-0 truncate font-semibold">{row.name}</span>
                  <b className="tabular-nums">{formatPaise(row.amountPaise)}</b>
                </p>
                <div className="flex items-center justify-between gap-3">
                  <span className="note">{when(row)}</span>
                  <span className="flex">
                    {row.untilMonth === null && row.fromMonth <= thisMonth && (
                      <ActionForm
                        action={stopIncomeAction.bind(null, row.id)}
                        label="Stop"
                        ariaLabel={`Stop ${row.name}`}
                        confirmMessage={`Stop ${row.name}? ${monthName(thisMonth, true)} will be the last month it counts.`}
                        className="min-h-11 px-2 text-[15px] font-semibold"
                      />
                    )}
                    <ActionForm
                      action={removeIncomeAction.bind(null, row.id)}
                      label="Delete"
                      ariaLabel={`Delete ${row.name}`}
                      confirmMessage={`Delete ${row.name}, ${formatPaise(row.amountPaise)}? It will no longer count in any month.`}
                      className="min-h-11 pl-2 text-[15px] font-semibold text-owe"
                    />
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <IncomeForm month={thisMonth} />
      {months.length > 0 && (
        <p className="px-1 text-sm text-muted">Saved is your income minus your own spending. In groups, only your share counts.</p>
      )}
    </main>
  );
}
