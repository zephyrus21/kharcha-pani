"use client";

import { useState } from "react";
import { formatPaise } from "@/lib/money";

export type ChartBar = { label: string; paise: number };

// Columns of one colour. Each is a button that names its amount, so nothing depends on reading heights.
export function BarChart({
  title,
  hint,
  bars,
  axis,
  note = "",
}: {
  title: string;
  hint: string;
  bars: ChartBar[];
  // Names under the chart: one for each bar, or just the two ends.
  axis: string[];
  note?: string;
}) {
  const [chosen, setChosen] = useState<number | null>(null);
  const picked = chosen === null ? undefined : bars[chosen];
  const max = Math.max(1, ...bars.map((b) => b.paise));
  const average = bars.reduce((sum, b) => sum + b.paise, 0) / bars.length;
  const perBar = axis.length === bars.length;

  return (
    <section aria-label={title} className="glass rounded-[30px] p-5">
      <div className="mb-3.5 flex items-baseline justify-between gap-3">
        <h2 className="text-[17px] font-semibold">{title}</h2>
        <p className="text-right font-semibold tabular-nums">
          {picked ? `${picked.label}: ${formatPaise(picked.paise)}` : hint}
        </p>
      </div>
      <div
        className="relative flex h-[150px] items-end border-b border-line"
        onPointerLeave={(e) => e.pointerType === "mouse" && setChosen(null)}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 border-t-[1.5px] border-dashed border-ink/50"
          style={{ bottom: `${(average / max) * 100}%` }}
        />
        {bars.map((bar, i) => (
          <button
            key={bar.label}
            type="button"
            aria-label={`${bar.label}: ${formatPaise(bar.paise)}`}
            aria-pressed={chosen === i}
            onClick={() => setChosen(i)}
            onFocus={() => setChosen(i)}
            onPointerEnter={(e) => e.pointerType === "mouse" && setChosen(i)}
            className="flex h-full min-w-0 flex-1 cursor-pointer items-end justify-center px-px"
          >
            <span
              className={`grow-y block w-full max-w-6 rounded-t-[4px] bg-bar transition-opacity ${picked && chosen !== i ? "opacity-40" : ""}`}
              style={{ height: bar.paise === 0 ? 0 : `${Math.max((bar.paise / max) * 100, 2)}%`, animationDelay: `${i * 12}ms` }}
            />
          </button>
        ))}
      </div>
      <div aria-hidden="true" className="note mt-1.5 flex! justify-between">
        {axis.map((name, i) => (
          <span key={i} className={perBar ? "min-w-0 flex-1 text-center" : ""}>
            {name}
          </span>
        ))}
      </div>
      <p className="note mt-2">
        Dashed line: average, {formatPaise(Math.round(average / 100) * 100)}.{note && ` ${note}`}
      </p>
    </section>
  );
}
