import { formatPaise } from "./money.ts";

export type SplitType = "equal" | "exact" | "percent";
export type Split = { userId: string; sharePaise: number; percentBp: number | null };

export function isSplitType(value: string): value is SplitType {
  return value === "equal" || value === "exact" || value === "percent";
}

const TOTAL_BP = 10000;
const CHECK_VALUES = "Check the split values.";

// Each person gets floor(total * weight / sum). Leftover paise go one each to the largest
// remainders, ties by ascending user ID. Output is sorted by user ID so input order never matters.
// Weights must stay small enough that total * weight is a safe integer.
export function allocate(
  totalPaise: number,
  weights: { userId: string; weight: number }[],
): { userId: string; sharePaise: number }[] {
  const sum = weights.reduce((acc, w) => acc + w.weight, 0);
  const parts = weights.map((w) => {
    const product = totalPaise * w.weight;
    return { userId: w.userId, floor: Math.floor(product / sum), rem: product % sum };
  });
  let spare = totalPaise - parts.reduce((acc, p) => acc + p.floor, 0);
  const byRemainder = [...parts].sort((a, b) =>
    b.rem - a.rem || (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0),
  );
  const extra = new Map<string, number>();
  for (const p of byRemainder) {
    if (spare === 0) break;
    extra.set(p.userId, 1);
    spare--;
  }
  return parts
    .map((p) => ({ userId: p.userId, sharePaise: p.floor + (extra.get(p.userId) ?? 0) }))
    .sort((a, b) => (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0));
}

export function computeSplits(
  type: SplitType,
  totalPaise: number,
  entries: { userId: string; value: number }[],
): { ok: true; splits: Split[] } | { ok: false; error: string } {
  if (!isSplitType(type)) return { ok: false, error: CHECK_VALUES };
  if (entries.length === 0 || new Set(entries.map((e) => e.userId)).size !== entries.length)
    return { ok: false, error: "Choose who to split with." };
  if (type !== "equal" && entries.some((e) => !Number.isInteger(e.value) || e.value < 0))
    return { ok: false, error: CHECK_VALUES };

  const byUser = (a: Split, b: Split) => (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0);

  if (type === "equal") {
    const shares = allocate(totalPaise, entries.map((e) => ({ userId: e.userId, weight: 1 })));
    return { ok: true, splits: shares.map((s) => ({ ...s, percentBp: null })).sort(byUser) };
  }

  const sum = entries.reduce((acc, e) => acc + e.value, 0);
  if (type === "exact") {
    if (sum !== totalPaise)
      return { ok: false, error: `Amounts add up to ${formatPaise(sum)}, not ${formatPaise(totalPaise)}.` };
    return {
      ok: true,
      splits: entries.map((e) => ({ userId: e.userId, sharePaise: e.value, percentBp: null })).sort(byUser),
    };
  }

  if (sum !== TOTAL_BP)
    return { ok: false, error: `Percentages add up to ${String(sum / 100)}%, not 100%.` };
  const shares = allocate(
    totalPaise,
    entries.map((e) => ({ userId: e.userId, weight: e.value })),
  );
  const bp = new Map(entries.map((e) => [e.userId, e.value]));
  return {
    ok: true,
    splits: shares.map((s) => ({ ...s, percentBp: bp.get(s.userId) ?? null })).sort(byUser),
  };
}
