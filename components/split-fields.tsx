import type { CSSProperties } from "react";
import { formatPaise } from "@/lib/money";
import type { SplitType } from "@/lib/split";

const SPLIT_OPTIONS: { id: SplitType; label: string }[] = [
  { id: "equal", label: "Equally" },
  { id: "exact", label: "Amounts" },
  { id: "percent", label: "Percent" },
];

export type SplitStatus = { ok: boolean; text: string } | null;

// Presentational only: the form owns the state and the live preview.
export function SplitFields({
  members,
  currentUserId,
  paidBy,
  onPaidBy,
  splitType,
  onSplitType,
  checked,
  onChecked,
  amounts,
  onAmount,
  percents,
  onPercent,
  shares,
  status,
}: {
  members: { id: string; label: string }[];
  currentUserId: string;
  paidBy: string;
  onPaidBy: (id: string) => void;
  splitType: SplitType;
  onSplitType: (type: SplitType) => void;
  checked: Record<string, boolean>;
  onChecked: (id: string, value: boolean) => void;
  amounts: Record<string, string>;
  onAmount: (id: string, value: string) => void;
  percents: Record<string, string>;
  onPercent: (id: string, value: string) => void;
  shares: Record<string, number>;
  status: SplitStatus;
}) {
  const nameOf = (m: { id: string; label: string }) => (m.id === currentUserId ? "You" : m.label);

  return (
    <div className="flex flex-col gap-5">
      <label className="flex flex-col gap-1">
        <span className="text-sm text-muted">Paid by</span>
        <select
          name="paidBy"
          value={paidBy}
          onChange={(e) => onPaidBy(e.target.value)}
          className="field"
        >
          {members.map((m) => (
            <option key={m.id} value={m.id}>
              {nameOf(m)}
            </option>
          ))}
        </select>
      </label>

      <fieldset className="flex flex-col gap-2">
        <legend className="pb-2 text-sm text-muted">Split</legend>
        <div
          className="segments"
          style={{ "--n": SPLIT_OPTIONS.length, "--at": SPLIT_OPTIONS.findIndex((o) => o.id === splitType) } as CSSProperties}
        >
          {SPLIT_OPTIONS.map((o) => (
            <label key={o.id} className="cursor-pointer text-sm font-semibold">
              <input
                type="radio"
                name="splitType"
                value={o.id}
                checked={splitType === o.id}
                onChange={() => onSplitType(o.id)}
                className="sr-only"
              />
              {o.label}
            </label>
          ))}
        </div>
      </fieldset>

      <ul className="pane flex flex-col bg-chip">
        {members.map((m) => {
          const label = nameOf(m);
          if (splitType === "equal") {
            return (
              <li key={m.id}>
                <label className="flex min-h-11 items-center gap-3 py-2">
                  <input
                    type="checkbox"
                    name="member"
                    value={m.id}
                    checked={!!checked[m.id]}
                    onChange={(e) => onChecked(m.id, e.target.checked)}
                    className="size-5 accent-act"
                  />
                  <span className="min-w-0 flex-1 truncate text-[15px] font-bold">{label}</span>
                  {shares[m.id] !== undefined && (
                    <span className="shrink-0 tabular-nums text-sm text-muted">{formatPaise(shares[m.id])}</span>
                  )}
                </label>
              </li>
            );
          }

          const isPercent = splitType === "percent";
          return (
            <li key={m.id}>
              <label className="flex min-h-11 items-center gap-3 py-2">
                <span className="min-w-0 flex-1 truncate text-[15px] font-bold">{label}</span>
                <span className="flex items-center gap-1">
                  {!isPercent && <span aria-hidden="true" className="text-sm text-muted">₹</span>}
                  <input
                    name={`value:${m.id}`}
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="0"
                    aria-label={`${isPercent ? "Percent" : "Amount"} for ${label}`}
                    value={(isPercent ? percents : amounts)[m.id] ?? ""}
                    onChange={(e) => (isPercent ? onPercent : onAmount)(m.id, e.target.value)}
                    className="min-h-11 w-24 rounded-[14px] border border-line bg-sheet px-3 text-right text-base tabular-nums text-ink outline-none focus-visible:ring-2 focus-visible:ring-act"
                  />
                  {isPercent && <span aria-hidden="true" className="text-sm text-muted">%</span>}
                </span>
              </label>
            </li>
          );
        })}
      </ul>

      <p
        role="status"
        aria-live="polite"
        className={`text-sm ${status && !status.ok ? "font-medium text-owe" : "text-muted"}`}
      >
        {status?.text}
      </p>
    </div>
  );
}
