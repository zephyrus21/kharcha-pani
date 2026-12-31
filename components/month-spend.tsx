"use client";

import { useState, type CSSProperties } from "react";
import { Amount } from "@/components/amount";
import { categoryById } from "@/lib/categories";
import { formatPaise } from "@/lib/money";
import { waterLevel } from "@/lib/water";

const Wave = () => (
  <svg viewBox="0 0 800 34" preserveAspectRatio="none">
    <path
      fill="currentColor"
      d="M0 17Q50 0 100 17T200 17T300 17T400 17T500 17T600 17T700 17T800 17V34H0Z"
    />
  </svg>
);

// The month is a glass of water that rises towards last month's total. Tapping a category shows
// that category's amount and pours the water to its level.
export function MonthSpend({
  monthName,
  totalPaise,
  lastMonthPaise,
  byCategory,
}: {
  monthName: string;
  totalPaise: number;
  lastMonthPaise: number;
  byCategory: { category: string; paise: number }[];
}) {
  const [chosen, setChosen] = useState<string | null>(null);
  const picked = byCategory.find((c) => c.category === chosen);
  const paise = picked ? picked.paise : totalPaise;

  return (
    <section className="flex flex-col gap-0.5">
      <div className="glass tumbler">
        <div
          className="water"
          aria-hidden="true"
          style={{ "--level": waterLevel(paise, lastMonthPaise) } as CSSProperties}
        >
          {/* The key replays the slosh whenever the amount changes. */}
          <div key={paise}>
            <Wave />
            <Wave />
          </div>
        </div>
        {lastMonthPaise > 0 && <p className="last-month">Last month {formatPaise(lastMonthPaise)}</p>}
        <div className="relative">
          <p className="text-[17px] font-medium" aria-live="polite">
            {picked ? `${categoryById(picked.category).label} in ${monthName}` : `Spent in ${monthName}`}
          </p>
          <Amount paise={paise} />
        </div>
      </div>
      {byCategory.length > 0 && (
        <div role="group" aria-label="By category" className="strip -mx-5 px-5 py-3">
          {byCategory.map(({ category, paise }) => {
            const c = categoryById(category);
            const on = picked?.category === category;
            return (
              <button
                key={category}
                type="button"
                aria-pressed={on}
                onClick={() => setChosen(on ? null : category)}
                className={`glass min-h-16 flex-[1_0_auto] rounded-[20px] px-2.5 py-2 text-left transition-[scale] duration-300 ease-(--spring) ${on ? "scale-[1.07]" : "active:scale-95"}`}
              >
                <span className="flex items-center gap-1.5 text-sm font-medium">
                  <span
                    aria-hidden="true"
                    className="size-[9px] shrink-0 rounded-full"
                    style={{ background: "var(--c)", "--c": c.color } as CSSProperties}
                  />
                  {c.label}
                </span>
                <span className="block text-[17px] leading-tight font-bold tabular-nums" style={{ fontStretch: "85%" }}>
                  {formatPaise(paise)}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
