import { and, eq, gte, lte, sql } from "drizzle-orm";
import { db } from "../db/index.ts";
import { expenseSplits, expenses, income, users } from "../db/schema.ts";
import { sameName } from "./categories.ts";
import { monthRange, parseMonth, shiftMonth } from "./dates.ts";
import { parseRupees } from "./money.ts";
import { isUuid } from "./uuid.ts";

const MAX_NAME = 60;
const MAX_MONTHS = 12;

export type Income = { id: string; name: string; amountPaise: number; fromMonth: string; untilMonth: string | null };
export type IncomeInput = { name: string; amountPaise: number; month: string; monthly: boolean };

export function parseIncomeInput(form: FormData): { ok: true; value: IncomeInput } | { ok: false; error: string } {
  const field = (key: string) => {
    const value = form.get(key);
    return typeof value === "string" ? value.trim() : "";
  };
  const amountPaise = parseRupees(field("amount"));
  if (amountPaise === null) return { ok: false, error: "Enter a valid amount, like 85000." };
  const name = field("name").replace(/\s+/g, " ");
  if (name === "" || [...name].length > MAX_NAME) return { ok: false, error: `Name must be 1 to ${MAX_NAME} characters.` };
  const month = field("month");
  // parseMonth gives back another month for anything it can't read.
  if (parseMonth(month) !== month) return { ok: false, error: "Choose a month, like 2026-12." };
  return { ok: true, value: { name, amountPaise, month, monthly: field("repeat") !== "once" } };
}

export async function getIncome(userId: string): Promise<Income[]> {
  const { id, name, amountPaise, fromMonth, untilMonth } = income;
  const rows = await db.select({ id, name, amountPaise, fromMonth, untilMonth }).from(income).where(eq(income.userId, userId));
  return rows.sort((a, b) => b.fromMonth.localeCompare(a.fromMonth) || a.name.localeCompare(b.name));
}

export function incomeIn(rows: Income[], month: string): number {
  return rows
    .filter((row) => row.fromMonth <= month && (row.untilMonth === null || month <= row.untilMonth))
    .reduce((sum, row) => sum + row.amountPaise, 0);
}

// Adding a monthly income under a name that is already there is a raise: the older one ends the month before.
// The lock makes two quick taps wait for each other, so a salary is never counted twice.
export async function addIncome(userId: string, { name, amountPaise, month, monthly }: IncomeInput): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("update");
    let untilMonth = monthly ? null : month;
    if (monthly) {
      const rows = await tx.select().from(income).where(eq(income.userId, userId));
      const same = rows.filter((row) => sameName(row.name, name) && row.untilMonth !== row.fromMonth);
      for (const row of same) {
        if (row.fromMonth === month) await tx.delete(income).where(eq(income.id, row.id));
        else if (row.fromMonth < month && (row.untilMonth === null || row.untilMonth >= month))
          await tx.update(income).set({ untilMonth: shiftMonth(month, -1) }).where(eq(income.id, row.id));
      }
      // Added for the past: it ends where the next one starts.
      const next = same.map((row) => row.fromMonth).filter((from) => from > month).sort()[0];
      if (next) untilMonth = shiftMonth(next, -1);
    }
    await tx.insert(income).values({ userId, name, amountPaise, fromMonth: month, untilMonth });
  });
}

const mine = (userId: string, id: string) => and(eq(income.id, id), eq(income.userId, userId));

// `month` is the last one that counts.
export async function stopIncome(userId: string, id: string, month: string): Promise<void> {
  if (!isUuid(id)) return;
  await db
    .update(income)
    .set({ untilMonth: month })
    .where(and(mine(userId, id), lte(income.fromMonth, month), sql`${income.untilMonth} is null`));
}

export async function removeIncome(userId: string, id: string): Promise<void> {
  if (!isUuid(id)) return;
  await db.delete(income).where(mine(userId, id));
}

export type MonthSaved = { month: string; incomePaise: number; spentPaise: number };

// The last 12 months, newest first, starting with the first month that has an income. Spending is my own share.
export async function getSavings(userId: string, rows: Income[], thisMonth: string): Promise<MonthSaved[]> {
  const first = rows.map((row) => row.fromMonth).sort()[0];
  if (!first || first > thisMonth) return [];
  const months: string[] = [];
  for (let month = thisMonth; month >= first && months.length < MAX_MONTHS; month = shiftMonth(month, -1)) months.push(month);

  const spentIn = sql<string>`to_char(${expenses.spentOn}, 'YYYY-MM')`;
  const spent = await db
    .select({ month: spentIn, paise: sql<number>`sum(${expenseSplits.sharePaise})::bigint`.mapWith(Number) })
    .from(expenseSplits)
    .innerJoin(expenses, eq(expenses.id, expenseSplits.expenseId))
    .where(
      and(
        eq(expenseSplits.userId, userId),
        gte(expenses.spentOn, `${months[months.length - 1]}-01`),
        sql`${expenses.spentOn} < ${monthRange(thisMonth).to}`,
      ),
    )
    .groupBy(spentIn);
  return months.map((month) => ({
    month,
    incomePaise: incomeIn(rows, month),
    spentPaise: spent.find((row) => row.month === month)?.paise ?? 0,
  }));
}
