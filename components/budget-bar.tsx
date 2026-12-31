// How much of a budget is used. Red when over. The amounts beside it say the same in words.
export function BudgetBar({ paise, budgetPaise }: { paise: number; budgetPaise: number }) {
  return (
    <span aria-hidden="true" className="block h-2.5 overflow-hidden rounded-full bg-chip shadow-[inset_0_0_0_1px_var(--color-line)]">
      <span
        className={`grow-x block h-full rounded-full ${paise > budgetPaise ? "bg-owe" : "bg-bar"}`}
        style={{ width: `${Math.min(100, (paise / budgetPaise) * 100)}%` }}
      />
    </span>
  );
}
