import Link from "next/link";
import { Amount } from "@/components/amount";
import { BarChart } from "@/components/bar-chart";
import { BudgetList } from "@/components/budget-list";
import { ExpenseDays } from "@/components/expense-days";
import { ExpenseRow } from "@/components/expense-row";
import { SearchBox, SearchResults } from "@/components/expense-search";
import { InsightsFilters } from "@/components/insights-filters";
import { budgetUse, findCategory, toOwnCategories } from "@/lib/categories";
import { getOwnDetails } from "@/lib/accounts";
import { daysBefore, fullDate, monthName, monthRange, shortDate, todayIST } from "@/lib/dates";
import { listGroupOptions } from "@/lib/groups";
import { getSpending, parseCategory, parsePeriod, summarise, type Bar, type Unit } from "@/lib/insights";
import { getIncome, incomeIn } from "@/lib/income";
import { insightsHref } from "@/lib/insights-href";
import { formatPaise } from "@/lib/money";
import { requireUser } from "@/lib/session";
import { getCategories } from "@/lib/user-categories";

// How many expenses are listed before Show all.
const FIRST = 10;

const TITLES: Record<Unit, string> = {
  day: "Day by day",
  week: "Week by week",
  month: "Month by month",
  year: "Year by year",
};

function format(date: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat("en-IN", { ...options, timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
}

function barLabel(bar: Bar, unit: Unit) {
  if (unit === "day") return shortDate(bar.from);
  if (unit === "week") return bar.from === bar.to ? shortDate(bar.from) : `${shortDate(bar.from)} to ${shortDate(bar.to)}`;
  return unit === "month" ? format(bar.from, { month: "short", year: "numeric" }) : bar.from.slice(0, 4);
}

function Change({ now, before }: { now: number; before: number }) {
  if (before === 0) return <span>New</span>;
  const percent = Math.round(((now - before) / before) * 100);
  if (percent === 0) return <span>Same as before</span>;
  const up = percent > 0;
  return (
    <span className={`font-semibold ${up ? "text-owe" : "text-owed"}`}>
      <span aria-hidden="true">{up ? "↑" : "↓"}</span>
      <span className="sr-only">{up ? "Up" : "Down"}</span> {Math.abs(percent).toLocaleString("en-IN")}%
    </span>
  );
}

function share(part: number, whole: number) {
  const percent = Math.round((part / whole) * 100);
  return percent === 0 ? "Under 1%" : `${percent}%`;
}

export default async function InsightsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  const params = await searchParams;
  const search = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  if (search !== "") return <SearchResults userId={user.id} search={search} />;

  const period = parsePeriod(params, todayIST());
  const month = period.from.slice(0, 7);
  const [spending, groups, categories, { monthlyBudgetPaise }, income] = await Promise.all([
    // Up to the end of the month, as budgets on Home count later dates too. The rest of the screen stops at period.to.
    getSpending(user.id, period.prevFrom, period.range === "month" ? daysBefore(monthRange(month).to, 1) : period.to),
    listGroupOptions(user.id),
    getCategories(user.id),
    getOwnDetails(user.id),
    getIncome(user.id),
  ]);
  const category = parseCategory(params.category, categories);
  const rows = toOwnCategories(categories, spending);
  const name = (id: string) => findCategory(categories, id).label;
  const where = params.where === "personal" || groups.some((g) => g.id === params.where) ? String(params.where) : "";
  // Custom dates stay as typed, even when reversed, so the address always matches the two date boxes.
  const typed = period.range === "custom" ? { from: String(params.from), to: String(params.to) } : period;
  const filter = { range: period.range, from: typed.from, to: typed.to, where, category };
  // Budgets are for one whole month of everything, so they only fit these two ranges and no group.
  const inMonth = rows.filter((row) => row.spentOn >= period.from);
  const showBudgets = (period.range === "month" || period.range === "last") && where === "";
  const budgets = showBudgets
    ? budgetUse(categories, inMonth).filter((c) => category === "" || (category === "-rent" ? c.id !== "rent" : c.id === category))
    : [];
  const budgetLeft =
    showBudgets && category === "" && monthlyBudgetPaise !== null
      ? monthlyBudgetPaise - inMonth.reduce((sum, row) => sum + row.sharePaise, 0)
      : null;
  // Savings only make sense for everything in one whole month.
  const showSaved = showBudgets && category === "";
  const incomePaise = incomeIn(income, month);
  const savedPaise = incomePaise - inMonth.reduce((sum, row) => sum + row.sharePaise, 0);
  const showAll = params.all === "1";
  const data = summarise(rows, period, where, category);
  const bars = data.bars.map((bar) => ({ label: barLabel(bar, data.unit), paise: bar.paise }));
  const topDay = data.weekdays?.reduce((best, day) => (day.paise > best.paise ? day : best));
  // Charts start fresh when the filters change, so an old bar never stays chosen.
  const key = insightsHref(filter);

  return (
    <main className="group page flex flex-1 flex-col gap-4 px-5 pt-2 pb-30">
      <h1 className="sr-only">Insights</h1>
      <SearchBox />
      <InsightsFilters
        filter={filter}
        categories={categories.filter((c) => c.state === "active" || c.id === category)}
        rentName={name("rent")}
        groups={groups.map(({ id, name }) => ({ id, name }))}
      />

      <section aria-label="Total" className="glass rounded-[30px] p-5">
        <p className="note">
          {fullDate(period.from)} to {fullDate(period.to)}
        </p>
        <Amount paise={data.totalPaise} />
        <p className="note">
          {data.prevPaise === 0 ? (
            "Nothing in the period before to compare with"
          ) : (
            <>
              <Change now={data.totalPaise} before={data.prevPaise} />, compared with {formatPaise(data.prevPaise)} for{" "}
              {shortDate(period.prevFrom)} to {shortDate(period.prevTo)}
            </>
          )}
        </p>
        {budgetLeft !== null && monthlyBudgetPaise !== null && (
          <p className="mt-1">
            <b className={budgetLeft < 0 ? "text-owe" : ""}>
              {formatPaise(Math.abs(budgetLeft))} {budgetLeft < 0 ? "over" : "left"}
            </b>{" "}
            of your {formatPaise(monthlyBudgetPaise)} budget
          </p>
        )}
        <dl className="mt-3.5 grid grid-cols-2 gap-3 border-t border-line pt-3.5">
          <div className="flex flex-col-reverse">
            <dt className="note">a day on average</dt>
            <dd className="text-[19px] font-bold tabular-nums">
              {formatPaise(Math.round(data.totalPaise / data.days / 100) * 100)}
            </dd>
          </div>
          <div className="relative flex flex-col-reverse">
            <dt className="note">
              {data.items.length === 0 ? (
                "expenses"
              ) : (
                <a href="#expenses" className="font-semibold text-ink underline underline-offset-4 after:absolute after:inset-0">
                  {data.items.length === 1 ? "expense" : "expenses"}
                </a>
              )}
            </dt>
            <dd className="text-[19px] font-bold tabular-nums">{data.items.length}</dd>
          </div>
        </dl>
      </section>

      {showSaved && (
        <Link href="/insights/savings" className="glass press flex items-center justify-between gap-3 rounded-[26px] px-5 py-4">
          {incomePaise === 0 ? (
            <span className="font-semibold">{income.length === 0 ? "Add your income to see what you save" : `No income in ${monthName(month, false)}`}</span>
          ) : (
            <span className="min-w-0">
              <span className="note">
                {savedPaise < 0 ? "Overspent" : "Saved"} in {monthName(month, false)}
                {period.range === "month" && " so far"}
              </span>
              <b className={`block text-2xl tabular-nums ${savedPaise < 0 ? "text-owe" : "text-owed"}`}>{formatPaise(Math.abs(savedPaise))}</b>
              <span className="note">of {formatPaise(incomePaise)} income</span>
            </span>
          )}
          <span className="shrink-0 font-semibold">{income.length === 0 ? "Add" : "See all"}</span>
        </Link>
      )}

      {data.items.length === 0 ? (
        <p className="glass rounded-[30px] p-5 text-muted">No expenses match these filters.</p>
      ) : (
        bars.length > 1 && (
          <BarChart
            key={`trend ${key}`}
            title={TITLES[data.unit]}
            hint="Tap a bar"
            bars={bars}
            axis={[period.from, period.to].map(period.from.slice(0, 4) === period.to.slice(0, 4) ? shortDate : fullDate)}
          />
        )
      )}

      {budgets.length > 0 && (
        <section aria-labelledby="budgets-heading" className="flex flex-col gap-1">
          <div className="flex min-h-11 items-center justify-between">
            <h2 id="budgets-heading" className="day">
              Budgets for {monthName(month, false)}
            </h2>
            <Link href="/categories" className="flex min-h-11 items-center px-1 font-semibold">
              Edit
            </Link>
          </div>
          <BudgetList items={budgets} />
        </section>
      )}

      {data.byCategory.length > 0 && (
        <section aria-label="By category" className="glass rounded-[30px] p-5 pb-2.5 group-has-[[aria-busy=true]]:pointer-events-none">
          <div className="mb-1 flex min-h-11 items-center justify-between gap-3">
            <h2 className="text-[17px] font-semibold">By category</h2>
            {category ? (
              <Link
                href={insightsHref({ ...filter, category: "" })}
                replace
                scroll={false}
                className="press flex min-h-11 items-center rounded-full bg-chip px-4 font-semibold shadow-[inset_0_0_0_1px_var(--color-line)]"
              >
                Show all
              </Link>
            ) : (
              <p className="note">Tap to filter</p>
            )}
          </div>
          {data.byCategory.map((row) => {
            const c = findCategory(categories, row.category);
            const on = row.category === category;
            const dim = category === "-rent" ? row.category === "rent" : category !== "" && !on;
            return (
              <Link
                key={row.category}
                href={insightsHref({ ...filter, category: on ? "" : row.category })}
                replace
                scroll={false}
                aria-current={on ? "true" : undefined}
                className={`grid grid-cols-[2.75rem_minmax(0,1fr)] items-center gap-3 border-t border-line py-2.5 transition-opacity ${dim ? "opacity-55" : ""}`}
              >
                <span aria-hidden="true" className="icon">
                  {c.emoji}
                </span>
                <span className="min-w-0">
                  <span className="flex justify-between gap-2 font-semibold">
                    <span className="truncate">{c.label}</span>
                    <b className="text-[18px] tabular-nums">{formatPaise(row.paise)}</b>
                  </span>
                  <span aria-hidden="true" className="my-1.5 block h-2 rounded-[4px] bg-line">
                    <span
                      className="grow-x block h-full rounded-[4px] bg-bar"
                      style={{ width: `${Math.max((row.paise / data.byCategory[0].paise) * 100, 1)}%` }}
                    />
                  </span>
                  <span className="note flex! justify-between gap-2">
                    <span>{share(row.paise, data.allPaise)} of spending</span>
                    <Change now={row.paise} before={row.prevPaise} />
                  </span>
                </span>
              </Link>
            );
          })}
        </section>
      )}

      {data.weekdays && topDay && (
        <BarChart
          key={`week ${key}`}
          title="Usual day of the week"
          hint={`${topDay.label} is highest`}
          bars={data.weekdays}
          axis={data.weekdays.map((day) => day.label)}
          note={`${name("rent")} and ${name("bills").toLowerCase()} left out.`}
        />
      )}

      {data.biggest.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="day">Biggest expenses</h2>
          <div className="glass pane flex flex-col">
            {data.biggest.map((item) => {
              const c = findCategory(categories, item.original ?? item.category);
              return (
                <ExpenseRow key={item.id} id={item.id} canOpen={item.canOpen} className="row">
                  <span aria-hidden="true" className="icon">
                    {c.emoji}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate">{item.description || c.label}</span>
                    <small className="truncate">
                      {shortDate(item.spentOn)}
                      {item.groupName && `, ${item.groupName}`}
                    </small>
                  </span>
                  <b>{formatPaise(item.sharePaise)}</b>
                </ExpenseRow>
              );
            })}
          </div>
        </section>
      )}

      {data.items.length > 0 && (
        <section id="expenses" aria-labelledby="expenses-heading" className="flex scroll-mt-5 flex-col gap-4">
          <h2 id="expenses-heading" className="px-1 text-[17px] font-semibold">
            All expenses ({data.items.length})
          </h2>
          <ExpenseDays items={showAll ? data.items : data.items.slice(0, FIRST)} categories={categories} />
          {!showAll && data.items.length > FIRST && (
            <Link href={`${key}${key.includes("?") ? "&" : "?"}all=1`} replace scroll={false} className="btn btn-quiet">
              Show all {data.items.length} expenses
            </Link>
          )}
        </section>
      )}
    </main>
  );
}
