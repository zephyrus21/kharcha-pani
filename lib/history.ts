import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db/index.ts";
import { groupChanges, groupMembers, users, type ExpenseSnapshot } from "../db/schema.ts";
import { fullDate } from "./dates.ts";
import { formatPaise } from "./money.ts";
import { isUuid } from "./uuid.ts";

const LATEST = 100;

// The latest edits and deletes in a group, or those of one expense, newest first. Empty for people outside the group.
export async function getChanges(userId: string, groupId: string, expenseId?: string) {
  if (!isUuid(groupId) || (expenseId !== undefined && !isUuid(expenseId))) return [];
  const rows = await db
    .select({
      id: groupChanges.id,
      expenseId: groupChanges.expenseId,
      byId: groupChanges.userId,
      before: groupChanges.before,
      after: groupChanges.after,
      createdAt: groupChanges.createdAt,
      exists: sql<boolean>`exists (select 1 from expense e where e.id = ${groupChanges.expenseId})`,
    })
    .from(groupChanges)
    .innerJoin(groupMembers, and(eq(groupMembers.groupId, groupChanges.groupId), eq(groupMembers.userId, userId)))
    .where(and(eq(groupChanges.groupId, groupId), expenseId === undefined ? undefined : eq(groupChanges.expenseId, expenseId)))
    .orderBy(desc(groupChanges.createdAt))
    .limit(LATEST);
  const people = new Set(
    rows.flatMap((row) => [
      row.byId,
      ...[row.before, row.after].flatMap((s) => (s ? [s.paidBy, ...Object.keys(s.shares)] : [])),
    ]),
  );
  const named = people.size
    ? await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, [...people]))
    : [];
  const names: Record<string, string | undefined> = Object.fromEntries(named.map((p) => [p.id, p.name]));
  return rows.map((row) => ({ ...row, names }));
}

// One line for each thing that is different.
export function describeChange(
  before: ExpenseSnapshot,
  after: ExpenseSnapshot,
  nameOf: (userId: string) => string,
  categoryOf: (id: string) => string,
): string[] {
  const split = (s: ExpenseSnapshot) =>
    Object.entries(s.shares)
      .map(([id, paise]) => `${nameOf(id)} ${formatPaise(paise)}`)
      .join(", ");
  const people = (s: ExpenseSnapshot) => Object.keys(s.shares).sort().join();
  // An equal split that only follows a new amount needs no line of its own.
  const splitChanged =
    before.splitType !== after.splitType ||
    people(before) !== people(after) ||
    (split(before) !== split(after) && (before.amountPaise === after.amountPaise || after.splitType !== "equal"));
  return [
    before.amountPaise !== after.amountPaise && `Amount: ${formatPaise(before.amountPaise)} to ${formatPaise(after.amountPaise)}`,
    before.description !== after.description && `Note: “${before.description}” to “${after.description}”`,
    before.category !== after.category && `Category: ${categoryOf(before.category)} to ${categoryOf(after.category)}`,
    before.spentOn !== after.spentOn && `Date: ${fullDate(before.spentOn)} to ${fullDate(after.spentOn)}`,
    before.paidBy !== after.paidBy && `Paid by: ${nameOf(before.paidBy)} to ${nameOf(after.paidBy)}`,
    splitChanged && `Split: ${split(before)} to ${split(after)}`,
  ].filter((line) => line !== false);
}
