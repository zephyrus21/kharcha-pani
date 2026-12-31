import { BudgetBar } from "@/components/budget-bar";
import type { BudgetUse } from "@/lib/categories";
import { formatPaise } from "@/lib/money";

export function BudgetList({ items }: { items: BudgetUse[] }) {
  return (
    <ul className="glass pane flex flex-col">
      {items.map((c) => (
        <li key={c.id} className="flex items-center gap-3 py-3">
          <span aria-hidden="true" className="icon shrink-0">
            {c.emoji}
          </span>
          <span className="min-w-0 flex-1">
            <span className="mb-1.5 flex flex-wrap justify-between gap-x-3">
              <b className="max-w-full min-w-24 flex-1 truncate">{c.label}</b>
              <span className={`tabular-nums ${c.paise > c.budgetPaise ? "font-bold text-owe" : ""}`}>
                {formatPaise(Math.abs(c.budgetPaise - c.paise))} {c.paise > c.budgetPaise ? "over" : "left"}
              </span>
            </span>
            <BudgetBar paise={c.paise} budgetPaise={c.budgetPaise} />
            <span className="note mt-1">
              {formatPaise(c.paise)} of {formatPaise(c.budgetPaise)}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}
