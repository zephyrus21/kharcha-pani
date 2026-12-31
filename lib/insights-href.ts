import type { Range } from "./insights.ts";

export type InsightsFilter = { range: Range; from: string; to: string; where: string; category: string };

// Kept apart from insights.ts, which reads the database and so can't be loaded in the browser.
export function insightsHref({ range, from, to, where, category }: InsightsFilter): string {
  const query = new URLSearchParams();
  if (range !== "month") query.set("range", range);
  if (range === "custom") {
    query.set("from", from);
    query.set("to", to);
  }
  if (where) query.set("where", where);
  if (category) query.set("category", category);
  return query.size === 0 ? "/insights" : `/insights?${query}`;
}
