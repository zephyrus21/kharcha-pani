"use client";

import { useRouter } from "next/navigation";
import { startTransition, useOptimistic } from "react";
import type { Category } from "@/lib/categories";
import { isDate } from "@/lib/dates";
import { insightsHref, type InsightsFilter } from "@/lib/insights-href";

const RANGES = [
  ["month", "This month"],
  ["last", "Last month"],
  ["3m", "3 months"],
  ["6m", "6 months"],
  ["year", "This year"],
  ["custom", "Custom"],
] as const;

// The filters live in the address, so Back and a refresh keep them.
export function InsightsFilters({
  filter,
  groups,
  categories,
  rentName,
}: {
  filter: InsightsFilter;
  groups: { id: string; name: string }[];
  categories: Category[];
  rentName: string;
}) {
  const router = useRouter();
  // Shows the new choice at once, while the numbers are on their way.
  const [shown, setShown] = useOptimistic(filter);
  const busy = shown !== filter;

  function change(patch: Partial<InsightsFilter>) {
    const next = { ...shown, ...patch };
    startTransition(() => {
      setShown(next);
      router.replace(insightsHref(next), { scroll: false });
    });
  }

  return (
    <div role="group" aria-label="Filters" aria-busy={busy} className="flex flex-col gap-3">
      <div role="group" aria-label="Time" className="strip -mx-5 px-5 py-1">
        {RANGES.map(([range, label]) => (
          <button
            key={range}
            type="button"
            aria-pressed={shown.range === range}
            onClick={() => change({ range })}
            className="press min-h-11 shrink-0 rounded-full bg-chip px-4 font-semibold shadow-[inset_0_0_0_1px_var(--color-line)] transition-[scale,background-color,color] duration-300 ease-(--spring) aria-pressed:bg-act aria-pressed:text-on-act"
          >
            {label}
          </button>
        ))}
      </div>
      {shown.range === "custom" && (
        <div className="grid grid-cols-2 gap-2.5">
          {(["from", "to"] as const).map((end) => (
            <label key={end} className="flex min-w-0 flex-col gap-1">
              <span className="text-sm text-muted">{end === "from" ? "From" : "To"}</span>
              <input
                type="date"
                defaultValue={shown[end]}
                onChange={(e) => isDate(e.target.value) && change({ [end]: e.target.value })}
                className="field px-3!"
              />
            </label>
          ))}
        </div>
      )}
      <div className="grid grid-cols-2 gap-2.5">
        <select aria-label="Where" value={shown.where} onChange={(e) => change({ where: e.target.value })} className="field min-w-0">
          <option value="">Everything</option>
          <option value="personal">Personal only</option>
          {groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
        <select aria-label="Category" value={shown.category} onChange={(e) => change({ category: e.target.value })} className="field min-w-0">
          <option value="">All categories</option>
          <option value="-rent">Except {rentName.toLowerCase()}</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.emoji} {c.label}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
