import Link from "next/link";
import { notFound } from "next/navigation";
import { findCategory } from "@/lib/categories";
import { fullDate, type Frequency } from "@/lib/dates";
import { recurringEnabled } from "@/lib/flags";
import { getGroup } from "@/lib/groups";
import { formatPaise } from "@/lib/money";
import { listRecurring } from "@/lib/recurring";
import { requireUser } from "@/lib/session";
import { getCategories } from "@/lib/user-categories";

const FREQUENCY_LABEL: Record<Frequency, string> = { weekly: "Weekly", monthly: "Monthly", yearly: "Yearly" };

const primaryClass =
  "btn";

export default async function RecurringListPage({
  searchParams,
}: {
  searchParams: Promise<{ group?: string | string[] }>;
}) {
  if (!recurringEnabled()) notFound();
  const user = await requireUser();
  const { group } = await searchParams;
  // Anything that is not a group I am in shows everything.
  const current = typeof group === "string" ? await getGroup(user.id, group) : null;
  const [rules, categories] = await Promise.all([listRecurring(user.id, current?.id), getCategories(user.id)]);

  return (
    <main className="page flex flex-1 flex-col gap-6 px-5 pt-4 pb-28">
      <header className="flex items-center gap-2 px-1">
        <Link
          href={current ? `/groups/${current.id}` : "/profile"}
          className="flex min-h-11 items-center pr-3 text-base font-semibold text-ink"
        >
          ← Back
        </Link>
        <h1 className="text-xl font-bold">Repeating expenses</h1>
      </header>

      {current && (
        <p className="px-1 text-sm">
          Group: <span className="font-semibold text-ink">{current.name}</span>
        </p>
      )}

      {rules.length === 0 ? (
        <div className="glass flex flex-col gap-4 rounded-[34px] p-6">
          <p className="text-base text-muted">Nothing repeats yet. Choose Repeat when you add an expense.</p>
          <Link href={current ? `/expenses/new?group=${current.id}` : "/expenses/new"} className={primaryClass}>
            Add expense
          </Link>
        </div>
      ) : (
        <ul className="glass pane flex flex-col">
          {rules.map((rule) => {
            const category = findCategory(categories, rule.category);
            const ended = rule.endDate !== null && rule.nextDate > rule.endDate;
            const status = rule.paused ? "Paused" : ended ? "Ended" : `Next ${fullDate(rule.nextDate)}`;
            return (
              <li key={rule.id}>
                <Link href={`/recurring/${rule.id}`} className="row">
                  <span aria-hidden="true" className="icon">
                    {category.emoji}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate">{rule.description || category.label}</span>
                    <small className="truncate">{`${FREQUENCY_LABEL[rule.frequency as Frequency]} · ${status}`}</small>
                    {rule.groupName && <small className="truncate">{rule.groupName}</small>}
                  </span>
                  <b>{formatPaise(rule.amountPaise)}</b>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
