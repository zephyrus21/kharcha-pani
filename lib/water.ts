// How full the month's glass is, in percent. The dashed line at 84 is the budget, or last month's total when there is
// no budget, and spending more goes above it. Without either there is no line, so any spending fills it over half.
export const LINE = 84;

export function waterLevel(paise: number, linePaise: number): number {
  if (paise <= 0) return 0;
  if (linePaise <= 0) return 58;
  return Math.min(97, Math.max(4, Math.round((LINE * paise) / linePaise)));
}
