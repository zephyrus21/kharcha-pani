import { parseRupees } from "./money.ts";

// What everyone starts with.
export const CATEGORIES: readonly { id: string; label: string; emoji: string; color: string }[] = [
  { id: "food", label: "Food", emoji: "🍔", color: "#ff8a54" },
  { id: "groceries", label: "Groceries", emoji: "🛒", color: "#4fc97a" },
  { id: "transport", label: "Transport", emoji: "🚗", color: "#43b4f5" },
  { id: "rent", label: "Rent", emoji: "🏠", color: "#8f78ff" },
  { id: "bills", label: "Bills", emoji: "🧾", color: "#ffc83d" },
  { id: "shopping", label: "Shopping", emoji: "🛍️", color: "#ff7db4" },
  { id: "health", label: "Health", emoji: "💊", color: "#2fcdbd" },
  { id: "fun", label: "Fun", emoji: "🎉", color: "#d974f2" },
  { id: "travel", label: "Travel", emoji: "✈️", color: "#5a8dff" },
  { id: "other", label: "Other", emoji: "📦", color: "#a7a3b8" },
];

// "removed" can't be chosen any more but still names old expenses.
// "theirs" belongs to someone I share a group with, and names the expenses they used it for.
export type Category = {
  id: string;
  label: string;
  emoji: string;
  budgetPaise: number | null;
  state: "active" | "removed" | "theirs";
};

export const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

// Anything unknown is shown as Other, which can't be removed.
export function findCategory(list: Category[], id: string): Category {
  return list.find((c) => c.id === id) ?? list.find((c) => c.id === "other")!;
}

// For totals and budgets. Someone else's category counts under mine with the same name, or under Other.
// `original` keeps the real one for showing.
export function toOwnCategories<T extends { category: string }>(list: Category[], rows: T[]): (T & { original: string })[] {
  const own = (id: string) => {
    const found = findCategory(list, id);
    if (found.state !== "theirs") return found.id;
    return list.find((c) => c.state === "active" && sameName(c.label, found.label))?.id ?? "other";
  };
  return rows.map((row) => ({ ...row, category: own(row.category), original: row.category }));
}

export type BudgetUse = { id: string; label: string; emoji: string; budgetPaise: number; paise: number };

// Each budget with what was spent on it, fullest first. `rows` are one month, after toOwnCategories.
export function budgetUse(list: Category[], rows: { category: string; sharePaise: number }[]): BudgetUse[] {
  return list
    .flatMap(({ id, label, emoji, budgetPaise, state }) => {
      if (state !== "active" || budgetPaise === null) return [];
      const paise = rows.reduce((sum, row) => (row.category === id ? sum + row.sharePaise : sum), 0);
      return { id, label, emoji, budgetPaise, paise };
    })
    .sort((a, b) => b.paise / b.budgetPaise - a.paise / a.budgetPaise);
}

const MAX_NAME = 30;
export type CategoryInput = { label: string; emoji: string; budgetPaise: number | null };

// Whole characters as people see them, so a joined emoji such as a family counts as one.
export const symbols = (text: string) => [...new Intl.Segmenter().segment(text)].map((s) => s.segment);

export function parseCategoryInput(form: FormData): { ok: true; value: CategoryInput } | { ok: false; error: string } {
  const field = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value.trim() : "";
  };
  const emoji = field("emoji");
  if (emoji.length > 32 || symbols(emoji).length !== 1 || !/^(\p{Extended_Pictographic}|\p{Regional_Indicator})/u.test(emoji))
    return { ok: false, error: "Choose one emoji." };
  const label = field("name").replace(/\s+/g, " ");
  if (label === "" || [...label].length > MAX_NAME) return { ok: false, error: `Name must be 1 to ${MAX_NAME} characters.` };
  const budget = field("budget");
  const budgetPaise = budget === "" ? null : parseRupees(budget);
  if (budget !== "" && budgetPaise === null) return { ok: false, error: "Enter a valid budget, like 6000." };
  return { ok: true, value: { label, emoji, budgetPaise } };
}
