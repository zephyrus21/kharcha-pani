import { and, asc, desc, eq, gte, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import { db } from "../db/index.ts";
import { expenseSplits, expenses, groupMembers, groups } from "../db/schema.ts";
import { monthRange } from "./dates.ts";
import type { ExpenseInput, GroupExpenseInput } from "./expense-input.ts";
import type { Split } from "./split.ts";
import { isUuid } from "./uuid.ts";

type Querier = Pick<typeof db, "select">;

function personal(userId: string) {
  return and(eq(expenses.createdBy, userId), isNull(expenses.groupId));
}

export async function createPersonalExpense(userId: string, input: ExpenseInput): Promise<string> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(expenses)
      .values({
        paidBy: userId,
        createdBy: userId,
        description: input.description,
        amountPaise: input.amountPaise,
        category: input.category,
        spentOn: input.spentOn,
      })
      .returning({ id: expenses.id });
    await tx
      .insert(expenseSplits)
      .values({ expenseId: row.id, userId, sharePaise: input.amountPaise });
    return row.id;
  });
}

export async function getPersonalExpense(userId: string, id: string) {
  if (!isUuid(id)) return null;
  const [row] = await db
    .select()
    .from(expenses)
    .where(and(eq(expenses.id, id), personal(userId)))
    .limit(1);
  return row ?? null;
}

export async function updatePersonalExpense(
  userId: string,
  id: string,
  input: ExpenseInput,
): Promise<boolean> {
  if (!isUuid(id)) return false;
  return db.transaction(async (tx) => {
    // Ownership is checked by this UPDATE; the split is only touched if it matched.
    const updated = await tx
      .update(expenses)
      .set({
        description: input.description,
        amountPaise: input.amountPaise,
        category: input.category,
        spentOn: input.spentOn,
        updatedAt: new Date(),
      })
      .where(and(eq(expenses.id, id), personal(userId)))
      .returning({ id: expenses.id });
    if (updated.length === 0) return false;
    await tx
      .update(expenseSplits)
      .set({ sharePaise: input.amountPaise })
      .where(eq(expenseSplits.expenseId, id));
    return true;
  });
}

export async function deletePersonalExpense(userId: string, id: string): Promise<boolean> {
  if (!isUuid(id)) return false;
  // expense_split rows go with the expense (ON DELETE CASCADE).
  const deleted = await db
    .delete(expenses)
    .where(and(eq(expenses.id, id), personal(userId)))
    .returning({ id: expenses.id });
  return deleted.length > 0;
}

// False for my share of an expense in a group I was removed from: it still counts, but can't be opened.
export function canOpen(userId: string) {
  return sql<boolean>`(${expenses.groupId} is null or exists (
    select 1 from group_member m where m.group_id = ${expenses.groupId} and m.user_id = ${userId}))`;
}

export async function getMonth(userId: string, month: string) {
  const { from, to } = monthRange(month);
  const rows = await db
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
    .leftJoin(groups, eq(groups.id, expenses.groupId))
    .where(
      and(
        eq(expenseSplits.userId, userId),
        ne(expenseSplits.sharePaise, 0),
        gte(expenses.spentOn, from),
        lt(expenses.spentOn, to),
      ),
    )
    .orderBy(desc(expenses.spentOn), desc(expenses.createdAt));

  const totals = new Map<string, number>();
  let totalPaise = 0;
  for (const row of rows) {
    totalPaise += row.sharePaise;
    totals.set(row.category, (totals.get(row.category) ?? 0) + row.sharePaise);
  }
  const byCategory = [...totals]
    .map(([category, paise]) => ({ category, paise }))
    .sort((a, b) => b.paise - a.paise || a.category.localeCompare(b.category));

  return { totalPaise, byCategory, items: rows };
}

// True only when every listed user is a member of the group. Empty lists and duplicates are fine.
// The lock makes removing one of them wait until the caller's transaction ends (see removeMember).
export async function allMembers(q: Querier, groupId: string, userIds: string[]): Promise<boolean> {
  const unique = [...new Set(userIds)];
  const rows = await q
    .select({ userId: groupMembers.userId })
    .from(groupMembers)
    .where(and(eq(groupMembers.groupId, groupId), inArray(groupMembers.userId, unique)))
    .for("share");
  return rows.length === unique.length;
}

export function assertSplitsMatch(input: GroupExpenseInput) {
  const sum = input.splits.reduce((acc, s) => acc + s.sharePaise, 0);
  if (sum !== input.amountPaise) throw new Error("Splits must add up to the total.");
}

function splitRows(expenseId: string, splits: Split[]) {
  return splits.map((s) => ({
    expenseId,
    userId: s.userId,
    sharePaise: s.sharePaise,
    percentBp: s.percentBp,
  }));
}

// Caller, payer and everyone in the split must all be members, checked in one query.
export async function createGroupExpense(
  userId: string,
  groupId: string,
  input: GroupExpenseInput,
): Promise<string | null> {
  if (!isUuid(groupId)) return null;
  assertSplitsMatch(input);
  return db.transaction(async (tx) => {
    const people = [userId, input.paidBy, ...input.splits.map((s) => s.userId)];
    if (!(await allMembers(tx, groupId, people))) return null;
    const [row] = await tx
      .insert(expenses)
      .values({
        groupId,
        paidBy: input.paidBy,
        createdBy: userId,
        description: input.description,
        amountPaise: input.amountPaise,
        category: input.category,
        spentOn: input.spentOn,
        splitType: input.splitType,
      })
      .returning({ id: expenses.id });
    await tx.insert(expenseSplits).values(splitRows(row.id, input.splits));
    return row.id;
  });
}

// The expense's group, or null when this user may not change it. Any member may, unless someone in the expense
// has been removed from the group: changing it would give them a balance nobody could settle.
async function changeableGroup(q: Querier, userId: string, id: string): Promise<string | null> {
  // Locked first, so the people read next can't be changed by another edit.
  const [row] = await q
    .select({ groupId: expenses.groupId, paidBy: expenses.paidBy })
    .from(expenses)
    .where(eq(expenses.id, id))
    .for("update");
  if (!row?.groupId) return null;
  const splits = await q
    .select({ userId: expenseSplits.userId })
    .from(expenseSplits)
    .where(eq(expenseSplits.expenseId, id));
  const people = [userId, row.paidBy, ...splits.map((s) => s.userId)];
  return (await allMembers(q, row.groupId, people)) ? row.groupId : null;
}

export async function updateGroupExpense(
  userId: string,
  id: string,
  input: GroupExpenseInput,
): Promise<boolean> {
  if (!isUuid(id)) return false;
  assertSplitsMatch(input);
  return db.transaction(async (tx) => {
    const groupId = await changeableGroup(tx, userId, id);
    if (groupId === null) return false;

    const people = [userId, input.paidBy, ...input.splits.map((s) => s.userId)];
    if (!(await allMembers(tx, groupId, people))) return false;

    // created_by is deliberately not in the SET list.
    await tx
      .update(expenses)
      .set({
        paidBy: input.paidBy,
        description: input.description,
        amountPaise: input.amountPaise,
        category: input.category,
        spentOn: input.spentOn,
        splitType: input.splitType,
        updatedAt: new Date(),
      })
      .where(eq(expenses.id, id));
    await tx.delete(expenseSplits).where(eq(expenseSplits.expenseId, id));
    await tx.insert(expenseSplits).values(splitRows(id, input.splits));
    return true;
  });
}

export async function deleteGroupExpense(userId: string, id: string): Promise<boolean> {
  if (!isUuid(id)) return false;
  return db.transaction(async (tx) => {
    if ((await changeableGroup(tx, userId, id)) === null) return false;
    const deleted = await tx.delete(expenses).where(eq(expenses.id, id)).returning({ id: expenses.id });
    return deleted.length > 0;
  });
}

export async function getGroupExpense(userId: string, id: string) {
  if (!isUuid(id)) return null;
  const [row] = await db
    .select({ expense: expenses })
    .from(expenses)
    .innerJoin(
      groupMembers,
      and(eq(groupMembers.groupId, expenses.groupId), eq(groupMembers.userId, userId)),
    )
    .where(eq(expenses.id, id))
    .limit(1);
  if (!row) return null;

  const splits = await db
    .select({
      userId: expenseSplits.userId,
      sharePaise: expenseSplits.sharePaise,
      percentBp: expenseSplits.percentBp,
    })
    .from(expenseSplits)
    .where(eq(expenseSplits.expenseId, id))
    .orderBy(asc(expenseSplits.userId));
  return { ...row.expense, splits };
}
