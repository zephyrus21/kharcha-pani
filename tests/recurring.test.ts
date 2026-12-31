import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { asc, eq, inArray, or } from "drizzle-orm";
import { db } from "../db/index.ts";
import { expenseSplits, expenses, groups, recurringExpenses, recurringSplits, users } from "../db/schema.ts";
import type { ExpenseInput, GroupExpenseInput } from "../lib/expense-input.ts";
import { deletePersonalExpense, getMonth, updatePersonalExpense } from "../lib/expenses.ts";
import { getGroupLedger, createGroup, getGroup, joinGroup } from "../lib/groups.ts";
import { parseSchedule, repeatSummary, type Schedule } from "../lib/recurring-input.ts";
import {
  createRecurring,
  deleteRecurring,
  getRecurring,
  listRecurring,
  runDue,
  setRecurringPaused,
  updateRecurring,
} from "../lib/recurring.ts";
import { computeSplits, type Split } from "../lib/split.ts";
import { testAccount } from "./fixtures.ts";

// runDue processes every rule in the database, so all dates here are long past: 2005 to 2013.
// Real rules start at most a year before they are created, so these calls cannot reach them. Never use future dates.
const [a, b, c, outsider] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
const ids = [a, b, c, outsider];
const TODAY = "2006-06-15";
const NOT_FOUND = { ok: false, error: "Repeating expense not found." };
const CHOOSE = { ok: false, error: "Choose people from this group." };

function personal(description: string, amountPaise = 1000): ExpenseInput {
  return { amountPaise, category: "food", description, spentOn: "2000-01-01" };
}

function schedule(date: string, frequency: Schedule["frequency"] = "monthly", endDate: string | null = null): Schedule {
  return { frequency, date, endDate };
}

async function mustCreate(
  userId: string,
  groupId: string | null,
  input: ExpenseInput | GroupExpenseInput,
  sched: Schedule,
  today: string,
): Promise<string> {
  const result = await createRecurring(userId, groupId, input, sched, today);
  assert.ok(result.ok, result.ok ? "" : result.error);
  return result.id;
}

async function entriesOf(ruleId: string) {
  return db
    .select({
      id: expenses.id,
      spentOn: expenses.spentOn,
      recurringOn: expenses.recurringOn,
      amountPaise: expenses.amountPaise,
      description: expenses.description,
      recurringId: expenses.recurringId,
    })
    .from(expenses)
    .where(eq(expenses.recurringId, ruleId))
    .orderBy(asc(expenses.spentOn));
}

// Expected split rows in the stored order (sorted by user ID).
const byUser = (rows: (string | number | null)[][]) =>
  [...rows].sort((x, y) => (String(x[0]) < String(y[0]) ? -1 : 1));

const dates = (rows: { spentOn: string }[]) => rows.map((r) => r.spentOn);

// Creates a group with a, b and c as members (outsider is not in it).
async function newGroup(name: string): Promise<string> {
  const id = await createGroup(a, name);
  const group = await getGroup(a, id);
  assert.ok(group?.inviteToken);
  assert.equal(await joinGroup(b, group.inviteToken), id);
  assert.equal(await joinGroup(c, group.inviteToken), id);
  return id;
}

function groupInput(
  paidBy: string,
  amountPaise: number,
  splitType: "exact" | "percent",
  entries: { userId: string; value: number }[],
  spentOn = "2006-06-15",
): GroupExpenseInput {
  const result = computeSplits(splitType, amountPaise, entries);
  if (!result.ok) throw new Error(result.error);
  return {
    amountPaise,
    category: "bills",
    description: "Internet",
    spentOn,
    paidBy,
    splitType,
    splits: result.splits as Split[],
  };
}

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};

before(async () => {
  await db.insert(users).values(ids.map((id) => ({ id, ...testAccount() })));
});

after(async () => {
  try {
    // Entries and rules reference users without cascade, so they go before the users. Groups cascade the rest.
    const involved = or(inArray(expenses.createdBy, ids), inArray(expenses.paidBy, ids));
    await db.delete(expenses).where(involved);
    await db
      .delete(recurringExpenses)
      .where(or(inArray(recurringExpenses.createdBy, ids), inArray(recurringExpenses.paidBy, ids)));
    await db.delete(groups).where(inArray(groups.createdBy, ids));
    await db.delete(users).where(inArray(users.id, ids));
  } finally {
    await db.$client.end();
  }
});

test("parseSchedule reads the repeat option, date and end date", () => {
  assert.deepEqual(parseSchedule(form({ repeat: "monthly", spentOn: "2006-01-31", endDate: "2006-12-31" })), {
    ok: true,
    value: { frequency: "monthly", date: "2006-01-31", endDate: "2006-12-31" },
  });
});

test("parseSchedule treats a blank end date as no end, and an end date on the start day as valid", () => {
  assert.deepEqual(parseSchedule(form({ repeat: "weekly", spentOn: "2006-01-31", endDate: "" })), {
    ok: true,
    value: { frequency: "weekly", date: "2006-01-31", endDate: null },
  });
  assert.deepEqual(parseSchedule(form({ repeat: "yearly", spentOn: "2006-01-31", endDate: "2006-01-31" })), {
    ok: true,
    value: { frequency: "yearly", date: "2006-01-31", endDate: "2006-01-31" },
  });
});

test("parseSchedule reports each error with its exact message", () => {
  const valid = { repeat: "weekly", spentOn: "2006-01-31", endDate: "" };
  const how = { ok: false, error: "Choose how often it repeats." };
  const date = { ok: false, error: "Enter a valid date." };
  const endDate = { ok: false, error: "Enter a valid end date." };
  const before = { ok: false, error: "The end date can't be before the date." };

  assert.deepEqual(parseSchedule(form({ ...valid, repeat: "" })), how);
  assert.deepEqual(parseSchedule(form({ ...valid, repeat: "daily" })), how);
  assert.deepEqual(parseSchedule(form({ ...valid, spentOn: "2006-02-30" })), date);
  assert.deepEqual(parseSchedule(form({ ...valid, endDate: "2006-13-01" })), endDate);
  assert.deepEqual(parseSchedule(form({ ...valid, endDate: "2006-01-30" })), before);
});

test("repeatSummary counts the entries added now and names the next date", () => {
  assert.equal(repeatSummary(schedule("2006-06-15"), TODAY), "Adds 1 expense now. Next: 15 Jul 2006");
  assert.equal(repeatSummary(schedule("2006-03-15"), TODAY), "Adds 4 expenses now. Next: 15 Jul 2006");
  assert.equal(repeatSummary(schedule("2006-07-01"), TODAY), "Next: 1 Jul 2006");
  // Ends before the next date: no "Next" part.
  assert.equal(repeatSummary(schedule("2006-03-15", "monthly", "2006-05-20"), TODAY), "Adds 3 expenses now.");
});

test("a rule dated today makes one entry with matching splits and advances next_date", async () => {
  const id = await mustCreate(a, null, personal("Rent", 50000), schedule("2006-06-15"), TODAY);
  const entries = await entriesOf(id);
  assert.deepEqual(dates(entries), ["2006-06-15"]);
  assert.equal(entries[0].recurringOn, "2006-06-15");
  assert.equal(entries[0].amountPaise, 50000);
  const splits = await db.select().from(expenseSplits).where(eq(expenseSplits.expenseId, entries[0].id));
  assert.deepEqual(splits.map((s) => [s.userId, s.sharePaise]), [[a, 50000]]);
  assert.equal((await getRecurring(a, id))?.nextDate, "2006-07-15");
});

test("a future date makes no entry yet", async () => {
  const id = await mustCreate(a, null, personal("Gym"), schedule("2006-07-01"), TODAY);
  assert.deepEqual(await entriesOf(id), []);
  assert.equal((await getRecurring(a, id))?.nextDate, "2006-07-01");
});

test("a date 3 months back makes all 4 entries", async () => {
  const id = await mustCreate(a, null, personal("Phone"), schedule("2006-03-15"), TODAY);
  assert.deepEqual(dates(await entriesOf(id)), ["2006-03-15", "2006-04-15", "2006-05-15", "2006-06-15"]);
  assert.equal((await getRecurring(a, id))?.nextDate, "2006-07-15");
});

test("a date more than 366 days back is refused and writes nothing", async () => {
  const before = (await listRecurring(a)).length;
  const refused = await createRecurring(a, null, personal("Old"), schedule("2005-06-13"), TODAY);
  assert.deepEqual(refused, { ok: false, error: "The first date can be at most a year ago." });
  assert.equal((await listRecurring(a)).length, before);

  // 366 days back is still allowed.
  assert.equal((await createRecurring(a, null, personal("Edge"), schedule("2005-06-14"), TODAY)).ok, true);
});

test("review 1: two runDue calls at the same moment create each entry once", async () => {
  const id = await mustCreate(a, null, personal("Maid"), schedule("2006-01-01"), "2006-01-01");
  await Promise.all([runDue("2006-06-15"), runDue("2006-06-15")]);
  assert.deepEqual(dates(await entriesOf(id)), [
    "2006-01-01", "2006-02-01", "2006-03-01", "2006-04-01", "2006-05-01", "2006-06-01",
  ]);
  await runDue("2006-06-15");
  assert.equal((await entriesOf(id)).length, 6);
  assert.equal((await getRecurring(a, id))?.nextDate, "2006-07-01");
});

test("review 2: a monthly rule from the 31st gives 28 Feb then 31 Mar; a yearly rule from 29 Feb gives 28 Feb then 29 Feb", async () => {
  const monthly = await mustCreate(a, null, personal("Loan"), schedule("2007-01-31"), "2007-01-31");
  assert.equal((await getRecurring(a, monthly))?.nextDate, "2007-02-28");
  await runDue("2007-03-01");
  assert.deepEqual(dates(await entriesOf(monthly)), ["2007-01-31", "2007-02-28"]);
  await runDue("2007-04-01");
  assert.deepEqual(dates(await entriesOf(monthly)), ["2007-01-31", "2007-02-28", "2007-03-31"]);
  assert.equal((await getRecurring(a, monthly))?.nextDate, "2007-04-30");

  const yearly = await mustCreate(a, null, personal("Licence"), schedule("2008-02-29", "yearly"), "2008-02-29");
  await runDue("2012-02-29");
  assert.deepEqual(dates(await entriesOf(yearly)), [
    "2008-02-29", "2009-02-28", "2010-02-28", "2011-02-28", "2012-02-29",
  ]);
  assert.equal((await getRecurring(a, yearly))?.nextDate, "2013-02-28");
});

test("review 3: after missed days, each missed entry keeps its own due date", async () => {
  const id = await mustCreate(a, null, personal("Milk"), schedule("2006-05-01", "weekly"), "2006-05-01");
  await runDue("2006-05-20");
  const entries = await entriesOf(id);
  assert.deepEqual(dates(entries), ["2006-05-01", "2006-05-08", "2006-05-15"]);
  for (const entry of entries) assert.equal(entry.recurringOn, entry.spentOn);
  assert.equal((await getRecurring(a, id))?.nextDate, "2006-05-22");
});

test("review 4: a deleted entry does not come back, and an entry's date can be changed freely", async () => {
  const id = await mustCreate(a, null, personal("Cable"), schedule("2006-08-10"), "2006-08-10");
  const [first] = await entriesOf(id);
  assert.equal(await deletePersonalExpense(a, first.id), true);
  await runDue("2006-08-31");
  assert.deepEqual(await entriesOf(id), []);

  await runDue("2006-09-10");
  const [sept] = await entriesOf(id);
  assert.deepEqual(dates([sept]), ["2006-09-10"]);
  assert.equal(
    await updatePersonalExpense(a, sept.id, { amountPaise: 1000, category: "food", description: "Cable", spentOn: "2030-01-01" }),
    true,
  );
  const [moved] = await entriesOf(id);
  assert.equal(moved.spentOn, "2030-01-01");
  assert.equal(moved.recurringOn, "2006-09-10");

  await runDue("2006-09-30");
  assert.equal((await entriesOf(id)).length, 1);
});

test("review 5: changing only the amount keeps the 31st, while the next date is 28 Feb", async () => {
  const id = await mustCreate(a, null, personal("Rent", 1000), schedule("2009-01-31"), "2009-01-31");
  assert.equal((await getRecurring(a, id))?.nextDate, "2009-02-28");

  const result = await updateRecurring(a, id, personal("Rent", 2000), schedule("2009-02-28"), "2009-02-01");
  assert.deepEqual(result, { ok: true });
  const rule = await getRecurring(a, id);
  assert.equal(rule?.startDate, "2009-01-31");
  assert.equal(rule?.nextDate, "2009-02-28");

  await runDue("2009-03-31");
  const entries = await entriesOf(id);
  assert.deepEqual(dates(entries), ["2009-01-31", "2009-02-28", "2009-03-31"]);
  assert.deepEqual(entries.map((e) => e.amountPaise), [1000, 2000, 2000]);
});

test("the end date is inclusive, and nothing is created after it", async () => {
  const id = await mustCreate(a, null, personal("Trial"), schedule("2010-01-10", "monthly", "2010-03-10"), "2010-01-10");
  await runDue("2010-12-31");
  assert.deepEqual(dates(await entriesOf(id)), ["2010-01-10", "2010-02-10", "2010-03-10"]);
  await runDue("2011-06-01");
  assert.equal((await entriesOf(id)).length, 3);
});

test("exact and percent group rules copy shares and percentages exactly, and show in the ledger and month", async () => {
  const groupId = await newGroup("Recurring split");

  const exactId = await mustCreate(
    a,
    groupId,
    groupInput(b, 9000, "exact", [
      { userId: a, value: 3000 },
      { userId: c, value: 6000 },
    ]),
    schedule("2006-06-15"),
    TODAY,
  );
  const [exact] = await entriesOf(exactId);
  const exactSplits = await db.select().from(expenseSplits).where(eq(expenseSplits.expenseId, exact.id)).orderBy(asc(expenseSplits.userId));
  assert.deepEqual(
    exactSplits.map((s) => [s.userId, s.sharePaise, s.percentBp]),
    byUser([[a, 3000, null], [c, 6000, null]]),
  );
  assert.ok((await getGroupLedger(a, groupId))?.items.some((i) => i.id === exact.id));
  assert.ok((await getMonth(a, "2006-06")).items.some((i) => i.id === exact.id));

  const percentId = await mustCreate(
    a,
    groupId,
    groupInput(a, 1000, "percent", [
      { userId: a, value: 3000 },
      { userId: c, value: 7000 },
    ]),
    schedule("2006-06-15"),
    TODAY,
  );
  const [percent] = await entriesOf(percentId);
  const percentSplits = await db.select().from(expenseSplits).where(eq(expenseSplits.expenseId, percent.id)).orderBy(asc(expenseSplits.userId));
  assert.deepEqual(
    percentSplits.map((s) => [s.userId, s.sharePaise, s.percentBp]),
    byUser([[a, 300, 3000], [c, 700, 7000]]),
  );
});

test("pausing creates the entries already due, then pausing and resuming creates nothing new", async () => {
  const id = await mustCreate(a, null, personal("Paper"), schedule("2006-01-05"), "2006-01-05");
  assert.equal(await setRecurringPaused(a, id, true, "2006-03-06"), true);
  assert.deepEqual(dates(await entriesOf(id)), ["2006-01-05", "2006-02-05", "2006-03-05"]);
  assert.equal((await getRecurring(a, id))?.nextDate, "2006-04-05");
  assert.equal((await getRecurring(a, id))?.paused, true);
});

test("pausing, missing two dates, then resuming creates neither of them", async () => {
  const id = await mustCreate(a, null, personal("Paper"), schedule("2006-01-05"), "2006-01-05");
  assert.equal(await setRecurringPaused(a, id, true, "2006-02-04"), true);
  await runDue("2006-04-10");
  assert.deepEqual(dates(await entriesOf(id)), ["2006-01-05"]);

  assert.equal(await setRecurringPaused(a, id, false, "2006-04-10"), true);
  assert.deepEqual(dates(await entriesOf(id)), ["2006-01-05"]);
  assert.equal((await getRecurring(a, id))?.nextDate, "2006-05-05");
});

test("resuming on a due date creates that day's entry", async () => {
  const id = await mustCreate(a, null, personal("Paper"), schedule("2006-01-05"), "2006-01-05");
  await setRecurringPaused(a, id, true, "2006-02-04");
  await setRecurringPaused(a, id, false, "2006-05-05");
  assert.deepEqual(dates(await entriesOf(id)), ["2006-01-05", "2006-05-05"]);
  assert.equal((await getRecurring(a, id))?.nextDate, "2006-06-05");
});

test("pausing and resuming on a day already created does not duplicate it", async () => {
  const id = await mustCreate(a, null, personal("Paper"), schedule("2006-01-05"), "2006-01-05");
  await setRecurringPaused(a, id, true, "2006-01-05");
  assert.equal(await setRecurringPaused(a, id, false, "2006-01-05"), true);
  assert.equal(await setRecurringPaused(a, id, false, "2006-01-05"), true);
  assert.deepEqual(dates(await entriesOf(id)), ["2006-01-05"]);
  assert.equal((await getRecurring(a, id))?.nextDate, "2006-02-05");
});

test("editing affects only later entries; overdue entries are created with the old values", async () => {
  const id = await mustCreate(a, null, personal("Rent", 1000), schedule("2006-01-05"), "2006-01-05");
  const result = await updateRecurring(a, id, personal("Rent", 2000), schedule("2006-02-05"), "2006-03-06");
  assert.deepEqual(result, { ok: true });
  assert.deepEqual((await entriesOf(id)).map((e) => e.amountPaise), [1000, 1000, 1000]);

  await runDue("2006-04-05");
  const entries = await entriesOf(id);
  assert.deepEqual(dates(entries), ["2006-01-05", "2006-02-05", "2006-03-05", "2006-04-05"]);
  assert.deepEqual(entries.map((e) => e.amountPaise), [1000, 1000, 1000, 2000]);
});

test("changing the frequency keeps the shown next date as the new start", async () => {
  const id = await mustCreate(a, null, personal("Milk"), schedule("2006-01-05"), "2006-01-05");
  assert.equal((await getRecurring(a, id))?.nextDate, "2006-02-05");
  const result = await updateRecurring(a, id, personal("Milk"), schedule("2006-02-05", "weekly"), "2006-01-20");
  assert.deepEqual(result, { ok: true });
  const rule = await getRecurring(a, id);
  assert.equal(rule?.frequency, "weekly");
  assert.equal(rule?.startDate, "2006-02-05");
  assert.equal(rule?.nextDate, "2006-02-05");

  await runDue("2006-02-19");
  assert.deepEqual(dates(await entriesOf(id)), ["2006-01-05", "2006-02-05", "2006-02-12", "2006-02-19"]);
});

test("a changed date that is in the past is refused and writes nothing", async () => {
  const id = await mustCreate(a, null, personal("Milk"), schedule("2006-04-05"), "2006-04-05");
  const result = await updateRecurring(a, id, personal("Changed", 5000), schedule("2006-04-01"), "2006-04-05");
  assert.deepEqual(result, { ok: false, error: "The next date can't be in the past." });
  const rule = await getRecurring(a, id);
  assert.equal(rule?.description, "Milk");
  assert.equal(rule?.amountPaise, 1000);
});

test("deleting a rule keeps its entries", async () => {
  const id = await mustCreate(a, null, personal("Gym"), schedule("2006-04-20"), "2006-04-20");
  const [entry] = await entriesOf(id);
  assert.equal(await deleteRecurring(a, id), true);
  assert.equal(await getRecurring(a, id), null);
  assert.equal(await deleteRecurring(a, id), false);
  const [kept] = await db.select().from(expenses).where(eq(expenses.id, entry.id));
  assert.equal(kept.description, "Gym");
  assert.equal(kept.recurringId, null);
});

test("an outsider cannot list, read, edit, pause or delete a personal rule", async () => {
  const id = await mustCreate(a, null, personal("Rent"), schedule("2006-07-01"), TODAY);
  assert.equal((await listRecurring(outsider)).some((r) => r.id === id), false);
  assert.equal(await getRecurring(outsider, id), null);
  assert.deepEqual(await updateRecurring(outsider, id, personal("Hacked", 1), schedule("2006-07-01"), TODAY), NOT_FOUND);
  assert.equal(await setRecurringPaused(outsider, id, true, TODAY), false);
  assert.equal(await deleteRecurring(outsider, id), false);
  const rule = await getRecurring(a, id);
  assert.equal(rule?.description, "Rent");
  assert.equal(rule?.paused, false);
});

test("an outsider cannot use a group rule or be its payer, and another member can edit it", async () => {
  const groupId = await newGroup("Rules access");
  const ruleId = await mustCreate(
    a,
    groupId,
    groupInput(b, 9000, "exact", [
      { userId: a, value: 3000 },
      { userId: c, value: 6000 },
    ]),
    schedule("2006-07-01"),
    TODAY,
  );
  assert.deepEqual(await listRecurring(outsider, groupId), []);
  assert.equal(await getRecurring(outsider, ruleId), null);
  assert.deepEqual(await updateRecurring(outsider, ruleId, personal("Hacked", 1), schedule("2006-07-01"), TODAY), NOT_FOUND);
  assert.equal(await setRecurringPaused(outsider, ruleId, true, TODAY), false);
  assert.equal(await deleteRecurring(outsider, ruleId), false);

  const outsiderPayer = groupInput(outsider, 9000, "exact", [
    { userId: a, value: 3000 },
    { userId: c, value: 6000 },
  ]);
  assert.deepEqual(await createRecurring(a, groupId, outsiderPayer, schedule("2006-07-01"), TODAY), CHOOSE);
  const outsiderSplit = groupInput(b, 9000, "exact", [
    { userId: a, value: 3000 },
    { userId: outsider, value: 6000 },
  ]);
  assert.deepEqual(await createRecurring(a, groupId, outsiderSplit, schedule("2006-07-01"), TODAY), CHOOSE);
  assert.deepEqual(await createRecurring(outsider, groupId, outsiderSplit, schedule("2006-07-01"), TODAY), CHOOSE);

  // Member b may edit and pause a rule that a created.
  const edit = groupInput(b, 12000, "exact", [
    { userId: a, value: 4000 },
    { userId: c, value: 8000 },
  ]);
  assert.deepEqual(await updateRecurring(b, ruleId, edit, schedule("2006-07-01"), TODAY), { ok: true });
  assert.equal((await getRecurring(a, ruleId))?.amountPaise, 12000);
  assert.equal(await setRecurringPaused(b, ruleId, true, TODAY), true);
});

test("listRecurring shows my rules and my groups' rules, unpaused first, then by next date", async () => {
  const groupId = await newGroup("Listing");
  const groupRule = await mustCreate(
    a,
    groupId,
    groupInput(a, 1000, "exact", [
      { userId: a, value: 500 },
      { userId: b, value: 500 },
    ]),
    schedule("2006-07-05"),
    TODAY,
  );
  const late = await mustCreate(a, null, personal("Late"), schedule("2006-07-20"), TODAY);
  const early = await mustCreate(a, null, personal("Early"), schedule("2006-07-10"), TODAY);
  const paused = await mustCreate(a, null, personal("Paused"), schedule("2006-07-01"), TODAY);
  await setRecurringPaused(a, paused, true, TODAY);

  const mine = (await listRecurring(a)).map((r) => r.id).filter((id) => [groupRule, late, early, paused].includes(id));
  assert.deepEqual(mine, [groupRule, early, late, paused]);
  assert.equal((await listRecurring(b)).some((r) => r.id === groupRule), true);
  assert.equal((await listRecurring(b)).some((r) => r.id === late), false);
  assert.deepEqual((await listRecurring(a, groupId)).map((r) => r.id), [groupRule]);
  assert.equal((await listRecurring(a, groupId))[0].groupName, "Listing");
});

test("malformed IDs give null, false or not found", async () => {
  assert.equal(await getRecurring(a, "not-a-uuid"), null);
  assert.equal(await deleteRecurring(a, "not-a-uuid"), false);
  assert.equal(await setRecurringPaused(a, "not-a-uuid", true, TODAY), false);
  assert.deepEqual(await updateRecurring(a, "not-a-uuid", personal("x"), schedule("2006-07-01"), TODAY), NOT_FOUND);
  assert.deepEqual(await listRecurring(a, "not-a-uuid"), []);
});

test("runDue carries on past a rule that fails and reports the failure", async () => {
  const good = await mustCreate(a, null, personal("Water"), schedule("2006-09-01"), "2006-09-01");
  const bad = await mustCreate(a, null, personal("Broken"), schedule("2006-09-01"), "2006-09-01");

  // A rule without splits cannot create an entry, so only this one fails.
  await db.delete(recurringSplits).where(eq(recurringSplits.recurringId, bad));

  const result = await runDue("2006-10-05");
  assert.ok(result.failed >= 1);
  assert.deepEqual(dates(await entriesOf(good)), ["2006-09-01", "2006-10-01"]);
  assert.deepEqual(dates(await entriesOf(bad)), ["2006-09-01"]);
});

test("extending a rule that has ended does not fill in the months between", async () => {
  const id = await mustCreate(a, null, personal("Gym"), schedule("2006-01-31", "monthly", "2006-02-28"), "2006-03-01");
  assert.deepEqual(dates(await entriesOf(id)), ["2006-01-31", "2006-02-28"]);
  const edit = schedule("2006-03-31", "monthly", "2006-12-31");
  assert.deepEqual(await updateRecurring(a, id, personal("Gym"), edit, "2006-06-15"), { ok: true });
  assert.deepEqual(dates(await entriesOf(id)), ["2006-01-31", "2006-02-28"]);
  assert.equal((await getRecurring(a, id))?.nextDate, "2006-06-30");
});
