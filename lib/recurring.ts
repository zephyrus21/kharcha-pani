import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "../db/index.ts";
import {
  expenseSplits,
  expenses,
  groupMembers,
  groups,
  recurringExpenses,
  recurringSplits,
} from "../db/schema.ts";
import { firstOccurrence, nextOccurrence, type Frequency } from "./dates.ts";
import type { ExpenseInput, GroupExpenseInput } from "./expense-input.ts";
import { canSpend, assertSplitsMatch } from "./expenses.ts";
import type { Schedule } from "./recurring-input.ts";
import type { Split } from "./split.ts";
import { isUuid } from "./uuid.ts";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type RecurringInput = ExpenseInput | GroupExpenseInput;

const NOT_FOUND = "Repeating expense not found.";
const CHOOSE_PEOPLE = "Choose people from this group.";

// A personal rule is paid and split by its creator; a group rule uses the form's payer and split.
function shapeOf(userId: string, input: RecurringInput) {
  if ("splits" in input) {
    assertSplitsMatch(input);
    return { paidBy: input.paidBy, splitType: input.splitType, splits: input.splits };
  }
  return {
    paidBy: userId,
    splitType: "equal",
    splits: [{ userId, sharePaise: input.amountPaise, percentBp: null }] satisfies Split[],
  };
}

// Rules I created (personal), or rules of groups I am in.
function mine(userId: string) {
  const myGroups = db
    .select({ groupId: groupMembers.groupId })
    .from(groupMembers)
    .where(eq(groupMembers.userId, userId));
  return or(
    and(eq(recurringExpenses.createdBy, userId), isNull(recurringExpenses.groupId)),
    inArray(recurringExpenses.groupId, myGroups),
  );
}

function splitRows(recurringId: string, splits: Split[]) {
  return splits.map((s) => ({
    recurringId,
    userId: s.userId,
    sharePaise: s.sharePaise,
    percentBp: s.percentBp,
  }));
}

// Creates every entry due on or before today, then moves next_date past them. Callers hold a transaction.
// The rule row is locked, so two callers at once cannot both create the same entry.
export async function createDue(tx: Tx, id: string, today: string): Promise<number> {
  const [rule] = await tx
    .select()
    .from(recurringExpenses)
    .where(eq(recurringExpenses.id, id))
    .for("update")
    .limit(1);
  if (!rule || rule.paused) return 0;

  const splits = await tx
    .select({
      userId: recurringSplits.userId,
      sharePaise: recurringSplits.sharePaise,
      percentBp: recurringSplits.percentBp,
    })
    .from(recurringSplits)
    .where(eq(recurringSplits.recurringId, id));
  const frequency = rule.frequency as Frequency;

  const dates: string[] = [];
  let due = rule.nextDate;
  while (due <= today && (rule.endDate === null || due <= rule.endDate)) {
    dates.push(due);
    due = nextOccurrence(rule.startDate, frequency, due);
  }
  if (dates.length === 0) return 0;
  // Never adds an expense for someone who is no longer in the group or for a closed one, and makes removing them wait for this one.
  if (rule.groupId !== null && !(await canSpend(tx, rule.groupId, [rule.paidBy, ...splits.map((s) => s.userId)])))
    return 0;

  // One insert for all entries: the database can be far away, so a query per entry would be slow.
  const rows = await tx
    .insert(expenses)
    .values(
      dates.map((date) => ({
        groupId: rule.groupId,
        paidBy: rule.paidBy,
        createdBy: rule.createdBy,
        description: rule.description,
        amountPaise: rule.amountPaise,
        category: rule.category,
        spentOn: date,
        splitType: rule.splitType,
        recurringId: id,
        recurringOn: date,
      })),
    )
    .onConflictDoNothing({ target: [expenses.recurringId, expenses.recurringOn] })
    .returning({ id: expenses.id });
  if (rows.length > 0) {
    await tx
      .insert(expenseSplits)
      .values(rows.flatMap((row) => splits.map((s) => ({ expenseId: row.id, ...s }))));
  }
  await tx.update(recurringExpenses).set({ nextDate: due }).where(eq(recurringExpenses.id, id));
  return rows.length;
}

export async function createRecurring(
  userId: string,
  groupId: string | null,
  input: RecurringInput,
  schedule: Schedule,
  today: string,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const earliest = new Date(Date.parse(`${today}T00:00:00Z`) - 366 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  if (schedule.date < earliest) return { ok: false, error: "The first date can be at most a year ago." };
  if (groupId !== null && !isUuid(groupId)) return { ok: false, error: CHOOSE_PEOPLE };

  const shape = shapeOf(userId, input);
  return db.transaction(async (tx) => {
    if (groupId !== null) {
      const people = [userId, shape.paidBy, ...shape.splits.map((s) => s.userId)];
      if (!(await canSpend(tx, groupId, people))) return { ok: false, error: CHOOSE_PEOPLE };
    }
    const [row] = await tx
      .insert(recurringExpenses)
      .values({
        groupId,
        paidBy: shape.paidBy,
        createdBy: userId,
        description: input.description,
        amountPaise: input.amountPaise,
        category: input.category,
        splitType: shape.splitType,
        frequency: schedule.frequency,
        startDate: schedule.date,
        nextDate: schedule.date,
        endDate: schedule.endDate,
      })
      .returning({ id: recurringExpenses.id });
    await tx.insert(recurringSplits).values(splitRows(row.id, shape.splits));
    await createDue(tx, row.id, today);
    return { ok: true, id: row.id };
  });
}

export async function updateRecurring(
  userId: string,
  id: string,
  input: RecurringInput,
  schedule: Schedule,
  today: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isUuid(id)) return { ok: false, error: NOT_FOUND };
  const shape = shapeOf(userId, input);
  return db.transaction(async (tx) => {
    const [rule] = await tx
      .select()
      .from(recurringExpenses)
      .where(and(eq(recurringExpenses.id, id), mine(userId)))
      .for("update")
      .limit(1);
    if (!rule) return { ok: false, error: NOT_FOUND };

    // Every check runs before the first write, so a refused edit leaves the rule and its entries as they were.
    if (rule.groupId !== null) {
      const people = [userId, shape.paidBy, ...shape.splits.map((s) => s.userId)];
      if (!(await canSpend(tx, rule.groupId, people))) return { ok: false, error: CHOOSE_PEOPLE };
    }
    const dateChanged = schedule.date !== rule.nextDate;
    if (dateChanged && schedule.date < today)
      return { ok: false, error: "The next date can't be in the past." };

    // Entries that were already due are created with the old values before the edit applies.
    await createDue(tx, id, today);
    const [current] = await tx
      .select({ nextDate: recurringExpenses.nextDate })
      .from(recurringExpenses)
      .where(eq(recurringExpenses.id, id));

    let startDate = rule.startDate;
    let nextDate = current.nextDate;
    if (dateChanged) {
      startDate = schedule.date;
      nextDate = schedule.date;
    } else if (schedule.frequency !== rule.frequency) {
      // The shown next date becomes the anchor, so the new frequency starts from it.
      startDate = nextDate;
    }
    // Only a rule that had ended is still behind here. Extending it starts from today, not from when it ended.
    if (!rule.paused && nextDate < today) nextDate = firstOccurrence(startDate, schedule.frequency, today);

    await tx
      .update(recurringExpenses)
      .set({
        paidBy: shape.paidBy,
        description: input.description,
        amountPaise: input.amountPaise,
        category: input.category,
        splitType: shape.splitType,
        frequency: schedule.frequency,
        startDate,
        nextDate,
        endDate: schedule.endDate,
      })
      .where(eq(recurringExpenses.id, id));
    await tx.delete(recurringSplits).where(eq(recurringSplits.recurringId, id));
    await tx.insert(recurringSplits).values(splitRows(id, shape.splits));
    await createDue(tx, id, today);
    return { ok: true };
  });
}

// Pausing first creates what is already due. Resuming skips the dates missed while paused.
export async function setRecurringPaused(
  userId: string,
  id: string,
  paused: boolean,
  today: string,
): Promise<boolean> {
  if (!isUuid(id)) return false;
  return db.transaction(async (tx) => {
    const [rule] = await tx
      .select()
      .from(recurringExpenses)
      .where(and(eq(recurringExpenses.id, id), mine(userId)))
      .for("update")
      .limit(1);
    if (!rule) return false;
    if (rule.paused === paused) return true;

    if (paused) {
      await createDue(tx, id, today);
      await tx.update(recurringExpenses).set({ paused: true }).where(eq(recurringExpenses.id, id));
      return true;
    }
    // Someone in it may have been removed from the group. It has to be edited before it can run again.
    if (rule.groupId !== null) {
      const splits = await tx
        .select({ userId: recurringSplits.userId })
        .from(recurringSplits)
        .where(eq(recurringSplits.recurringId, id));
      if (!(await canSpend(tx, rule.groupId, [rule.paidBy, ...splits.map((s) => s.userId)]))) return false;
    }
    const from = firstOccurrence(rule.startDate, rule.frequency as Frequency, today);
    const nextDate = rule.nextDate > from ? rule.nextDate : from;
    await tx
      .update(recurringExpenses)
      .set({ paused: false, nextDate })
      .where(eq(recurringExpenses.id, id));
    await createDue(tx, id, today);
    return true;
  });
}

// Removes the rule only. Entries it created stay, with their recurring_id cleared.
export async function deleteRecurring(userId: string, id: string): Promise<boolean> {
  if (!isUuid(id)) return false;
  const deleted = await db
    .delete(recurringExpenses)
    .where(and(eq(recurringExpenses.id, id), mine(userId)))
    .returning({ id: recurringExpenses.id });
  return deleted.length > 0;
}

export async function listRecurring(userId: string, groupId?: string) {
  if (groupId !== undefined && !isUuid(groupId)) return [];
  return db
    .select({
      id: recurringExpenses.id,
      groupId: recurringExpenses.groupId,
      groupName: groups.name,
      description: recurringExpenses.description,
      category: recurringExpenses.category,
      amountPaise: recurringExpenses.amountPaise,
      frequency: recurringExpenses.frequency,
      startDate: recurringExpenses.startDate,
      nextDate: recurringExpenses.nextDate,
      endDate: recurringExpenses.endDate,
      paused: recurringExpenses.paused,
    })
    .from(recurringExpenses)
    .leftJoin(groups, eq(groups.id, recurringExpenses.groupId))
    .where(
      and(
        mine(userId),
        groupId === undefined ? undefined : eq(recurringExpenses.groupId, groupId),
      ),
    )
    .orderBy(asc(recurringExpenses.paused), asc(recurringExpenses.nextDate));
}

export async function getRecurring(userId: string, id: string) {
  if (!isUuid(id)) return null;
  const [rule] = await db
    .select()
    .from(recurringExpenses)
    .where(and(eq(recurringExpenses.id, id), mine(userId)))
    .limit(1);
  if (!rule) return null;

  const splits = await db
    .select({
      userId: recurringSplits.userId,
      sharePaise: recurringSplits.sharePaise,
      percentBp: recurringSplits.percentBp,
    })
    .from(recurringSplits)
    .where(eq(recurringSplits.recurringId, id))
    .orderBy(asc(recurringSplits.userId));
  return { ...rule, splits };
}

// Runs each due rule in its own transaction, one after another. A failing rule is logged and counted.
export async function runDue(today: string): Promise<{ created: number; failed: number }> {
  const due = await db
    .select({ id: recurringExpenses.id })
    .from(recurringExpenses)
    .where(
      and(
        eq(recurringExpenses.paused, false),
        sql`${recurringExpenses.nextDate} <= ${today}`,
        or(isNull(recurringExpenses.endDate), sql`${recurringExpenses.nextDate} <= ${recurringExpenses.endDate}`),
      ),
    );

  let created = 0;
  let failed = 0;
  for (const { id } of due) {
    try {
      created += await db.transaction((tx) => createDue(tx, id, today));
    } catch (error) {
      failed++;
      console.error(`Repeating expense ${id} failed:`, error);
    }
  }
  return { created, failed };
}
