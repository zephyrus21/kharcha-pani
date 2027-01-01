import { ExpenseRow } from "@/components/expense-row";
import { findCategory, type Category } from "@/lib/categories";
import { dayLabel } from "@/lib/dates";
import type { Spend } from "@/lib/insights";
import { formatPaise } from "@/lib/money";

// Expenses under a heading for each day. A day outside `year`, or else the first one's year, says so.
export function ExpenseDays({ items, categories, year }: { items: Spend[]; categories: Category[]; year?: string }) {
  // Items arrive sorted by date, newest first, so consecutive rows share a group.
  const groups: { date: string; rows: Spend[] }[] = [];
  for (const item of items) {
    const last = groups[groups.length - 1];
    if (last && last.date === item.spentOn) last.rows.push(item);
    else groups.push({ date: item.spentOn, rows: [item] });
  }

  return groups.map((group) => (
    <section key={group.date} className="flex flex-col gap-3">
      <h2 className="day">
        {dayLabel(group.date)}
        {group.date.slice(0, 4) !== (year ?? items[0].spentOn.slice(0, 4)) && ` ${group.date.slice(0, 4)}`}
      </h2>
      <div className="glass pane flex flex-col">
        {group.rows.map((item) => {
          const c = findCategory(categories, item.original ?? item.category);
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
  ));
}
