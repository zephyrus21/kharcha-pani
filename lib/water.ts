// How full the month's glass is, in percent. Last month's total is the line at 84, and spending more goes above it.
// Without a last month there is no line, so any spending fills it a little over half.
export const LINE = 84;

export function waterLevel(paise: number, lastMonthPaise: number): number {
  if (paise <= 0) return 0;
  if (lastMonthPaise <= 0) return 58;
  return Math.min(97, Math.max(4, Math.round((LINE * paise) / lastMonthPaise)));
}
