import { formatPaise } from "@/lib/money";

type Row = { key: string; label: string; emoji?: string; paise: number };

// What the group spent, folded away until it is tapped. Both lists come with the biggest first.
export function GroupSpending({ totalPaise, paid, spentOn }: { totalPaise: number; paid: Row[]; spentOn: Row[] }) {
  // Nobody paid the most when the first two are level.
  const most = paid[0].paise === paid[1]?.paise ? null : paid[0].label;
  return (
    <details className="glass group/spent rounded-[30px]">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 p-5 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="note">Group spent</span>
          <b className="block text-2xl tabular-nums">{formatPaise(totalPaise)}</b>
          <span className="note break-words">
            {most ? `${most} paid the most` : `Mostly on ${spentOn[0].label}`}
          </span>
        </span>
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0 transition-transform duration-300 group-open/spent:rotate-180">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </summary>
      <div className="flex flex-col gap-5 px-5 pb-5">
        <Bars title="Who paid" rows={paid} />
        <Bars title="What it was spent on" rows={spentOn} />
        <p className="note">Full amounts, not only your share. Payments between people are left out.</p>
      </div>
    </details>
  );
}

function Bars({ title, rows }: { title: string; rows: Row[] }) {
  return (
    <section aria-label={title} className="flex flex-col gap-3 border-t border-line pt-4">
      <h2 className="text-[17px] font-semibold">{title}</h2>
      <ul className="flex flex-col gap-3">
        {rows.map((row) => (
          <li key={row.key}>
            <p className="flex justify-between gap-3">
              <span className="min-w-0 truncate">
                {row.emoji && <span aria-hidden="true">{row.emoji} </span>}
                {row.label}
              </span>
              <b className="tabular-nums">{formatPaise(row.paise)}</b>
            </p>
            <span aria-hidden="true" className="mt-1.5 block h-2 rounded-[4px] bg-line">
              <span
                className="grow-x block h-full rounded-[4px] bg-bar"
                style={{ width: `${Math.max((row.paise / rows[0].paise) * 100, 1)}%` }}
              />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
