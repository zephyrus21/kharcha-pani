import { and, desc, eq, gte, ilike, inArray, lte, ne, or, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "../db/index.ts";
import { expenseSplits, expenses, groups, users } from "../db/schema.ts";
import type { Category } from "./categories.ts";
import { isDate, shiftMonth } from "./dates.ts";
import { canOpen } from "./expenses.ts";
import { parseRupees } from "./money.ts";

const DAY = 86_400_000;

export type Range = "month" | "last" | "3m" | "6m" | "year" | "custom";
// All four dates are included in their period.
export type Period = { range: Range; from: string; to: string; prevFrom: string; prevTo: string };

const time = (date: string) => Date.parse(`${date}T00:00:00Z`);
const addDays = (date: string, days: number) => new Date(time(date) + days * DAY).toISOString().slice(0, 10);
const countDays = (from: string, to: string) => (time(to) - time(from)) / DAY + 1;
const monthEnd = (month: string) => addDays(`${shiftMonth(month, 1)}-01`, -1);

// The same day in an earlier month, or that month's last day when it is shorter.
function monthsBack(date: string, by: number): string {
  const month = shiftMonth(date.slice(0, 7), -by);
  const day = `${month}${date.slice(7)}`;
  const last = monthEnd(month);
  return day < last ? day : last;
}

// A period that is still running is compared with the same part of the one before it.
export function parsePeriod(params: { range?: unknown; from?: unknown; to?: unknown }, today: string): Period {
  const { range, from, to } = params;
  const month = today.slice(0, 7);
  if (range === "custom" && typeof from === "string" && typeof to === "string" && isDate(from) && isDate(to)) {
    const [start, end] = from <= to ? [from, to] : [to, from];
    return { range, from: start, to: end, prevFrom: addDays(start, -countDays(start, end)), prevTo: addDays(start, -1) };
  }
  if (range === "last") {
    const [last, before] = [shiftMonth(month, -1), shiftMonth(month, -2)];
    return { range, from: `${last}-01`, to: monthEnd(last), prevFrom: `${before}-01`, prevTo: monthEnd(before) };
  }
  const back = (name: Range, start: string, months: number): Period => ({
    range: name,
    from: `${start}-01`,
    to: today,
    prevFrom: `${shiftMonth(start, -months)}-01`,
    prevTo: monthsBack(today, months),
  });
  if (range === "3m") return back(range, shiftMonth(month, -2), 3);
  if (range === "6m") return back(range, shiftMonth(month, -5), 6);
  if (range === "year") return back(range, `${today.slice(0, 4)}-01`, 12);
  return back("month", month, 1);
}

// "" is every category and "-rent" is all but rent, which is usually big enough to hide the others.
export function parseCategory(value: unknown, list: Category[]): string {
  return value === "-rent" || list.some((c) => c.id === value && c.state !== "theirs") ? String(value) : "";
}

export type Spend = {
  id: string;
  groupId: string | null;
  groupName: string | null;
  description: string;
  category: string;
  spentOn: string;
  sharePaise: number;
  canOpen: boolean;
  // The category before toOwnCategories.
  original?: string;
};

// The user's own share of every expense between two dates, both included.
// ponytail: rows are added up in memory; move the sums into SQL if someone has tens of thousands.
export async function getSpending(userId: string, from: string, to: string): Promise<Spend[]> {
  return spending(userId, and(gte(expenses.spentOn, from), lte(expenses.spentOn, to)));
}

const payer = alias(users, "payer");

function spending(userId: string, where: SQL | undefined) {
  return db
    .select({
      id: expenses.id,
      groupId: expenses.groupId,
      groupName: groups.name,
      description: expenses.description,
      category: expenses.category,
      spentOn: expenses.spentOn,
      sharePaise: expenseSplits.sharePaise,
      canOpen: canOpen(userId),
    })
    .from(expenseSplits)
    .innerJoin(expenses, eq(expenses.id, expenseSplits.expenseId))
    .innerJoin(payer, eq(payer.id, expenses.paidBy))
    .leftJoin(groups, eq(groups.id, expenses.groupId))
    .where(and(eq(expenseSplits.userId, userId), ne(expenseSplits.sharePaise, 0), where))
    .orderBy(desc(expenses.spentOn), desc(expenses.createdAt))
    .$dynamic();
}

export const MAX_FOUND = 100;

// My expenses from any time where every word is in the note, category, group or payer's name, or is the amount.
// Returns one more than MAX_FOUND when there are more.
// With a day, only from that day, and then the text may be empty.
export async function searchSpending(userId: string, text: string, categories: Category[], day = ""): Promise<Spend[]> {
  const words = text.toLowerCase().split(/[\s₹]+/).filter(Boolean).slice(0, 10);
  if (words.length === 0 && day === "") return [];
  const matches = words.map((word) => {
    // % and _ mean "anything" to the database, so they are marked as plain characters.
    const like = `%${word.replace(/[\\%_]/g, "\\$&")}%`;
    const named = categories.filter((c) => c.label.toLowerCase().includes(word)).map((c) => c.id);
    const paise = parseRupees(word);
    return or(
      ilike(expenses.description, like),
      ilike(groups.name, like),
      ilike(payer.name, like),
      named.length > 0 ? inArray(expenses.category, named) : undefined,
      paise === null ? undefined : or(eq(expenses.amountPaise, paise), eq(expenseSplits.sharePaise, paise)),
    );
  });
  return spending(userId, and(...matches, day === "" ? undefined : eq(expenses.spentOn, day))).limit(MAX_FOUND + 1);
}

const sum = (rows: Spend[]) => rows.reduce((total, row) => total + row.sharePaise, 0);

export type Unit = "day" | "week" | "month" | "year";
export type Bar = { from: string; to: string; paise: number };

function toBars(rows: Spend[], from: string, to: string): { unit: Unit; bars: Bar[] } {
  const days = countDays(from, to);
  const unit = days <= 45 ? "day" : days <= 100 ? "week" : days <= 800 ? "month" : "year";
  const bars: Bar[] = [];
  for (let start = from; start <= to; start = addDays(bars[bars.length - 1].to, 1)) {
    const end =
      unit === "day" ? start
      : unit === "week" ? addDays(start, 6)
      : unit === "month" ? monthEnd(start.slice(0, 7))
      : `${start.slice(0, 4)}-12-31`;
    bars.push({ from: start, to: end < to ? end : to, paise: 0 });
  }
  for (const row of rows) bars.find((bar) => row.spentOn <= bar.to)!.paise += row.sharePaise;
  return { unit, bars };
}

const LUMPY = ["rent", "bills"];
const weekday = (date: string) => (new Date(time(date)).getUTCDay() + 6) % 7;

// An average for each day, Monday first. Null when there is too little to say anything.
function toWeekdays(rows: Spend[], from: string, to: string) {
  const days = countDays(from, to);
  const daily = rows.filter((row) => !LUMPY.includes(row.category));
  if (days < 14 || daily.length === 0) return null;
  const first = weekday(from);
  return ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((label, i) => {
    const times = Math.floor((days - 1 - ((i - first + 7) % 7)) / 7) + 1;
    return { label, paise: Math.round(sum(daily.filter((row) => weekday(row.spentOn) === i)) / times) };
  });
}

// `rows` covers both periods. `where` is "", "personal" or a group's ID.
export function summarise(rows: Spend[], period: Period, where: string, category: string) {
  const here = rows.filter((r) => where === "" || (where === "personal" ? r.groupId === null : r.groupId === where));
  const inCategory = (r: Spend) =>
    category === "" || (category === "-rent" ? r.category !== "rent" : r.category === category);
  const current = here.filter((r) => r.spentOn >= period.from && r.spentOn <= period.to);
  const previous = here.filter((r) => r.spentOn >= period.prevFrom && r.spentOn <= period.prevTo);
  const shown = current.filter(inCategory);

  // Every category stays listed while one is chosen, so it is easy to switch.
  const byCategory = [...new Set(current.map((r) => r.category))]
    .map((id) => ({
      category: id,
      paise: sum(current.filter((r) => r.category === id)),
      prevPaise: sum(previous.filter((r) => r.category === id)),
    }))
    .sort((a, b) => b.paise - a.paise || a.category.localeCompare(b.category));

  return {
    totalPaise: sum(shown),
    prevPaise: sum(previous.filter(inCategory)),
    allPaise: sum(current),
    // Newest first, like `rows`.
    items: shown,
    days: countDays(period.from, period.to),
    byCategory,
    ...toBars(shown, period.from, period.to),
    weekdays: toWeekdays(shown, period.from, period.to),
    biggest: [...shown].sort((a, b) => b.sharePaise - a.sharePaise).slice(0, 5),
  };
}
