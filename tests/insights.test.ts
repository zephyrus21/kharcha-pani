import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { inArray } from "drizzle-orm";
import { db } from "../db/index.ts";
import { expenses, groups, users } from "../db/schema.ts";
import { createGroupExpense, createPersonalExpense } from "../lib/expenses.ts";
import { createGroup, joinGroup } from "../lib/groups.ts";
import { CATEGORIES } from "../lib/categories.ts";
import { getSpending, parseCategory as parseWith, parsePeriod, summarise, type Spend } from "../lib/insights.ts";
import { testAccount } from "./fixtures.ts";

const a = crypto.randomUUID();
const b = crypto.randomUUID();
const ids = [a, b];
const groupIds: string[] = [];

before(async () => {
  await db.insert(users).values([
    { id: a, ...testAccount(), name: "A" },
    { id: b, ...testAccount(), name: "B" },
  ]);
});

after(async () => {
  try {
    await db.delete(expenses).where(inArray(expenses.createdBy, ids));
    await db.delete(groups).where(inArray(groups.id, groupIds));
    await db.delete(users).where(inArray(users.id, ids));
  } finally {
    await db.$client.end();
  }
});

const dates = (params: Parameters<typeof parsePeriod>[0], today: string) => {
  const { from, to, prevFrom, prevTo } = parsePeriod(params, today);
  return [from, to, prevFrom, prevTo];
};

test("this month is compared with the same days of last month", () => {
  assert.deepEqual(dates({}, "2026-12-10"), ["2026-12-01", "2026-12-10", "2026-11-01", "2026-11-10"]);
  assert.deepEqual(dates({}, "2027-03-31"), ["2027-03-01", "2027-03-31", "2027-02-01", "2027-02-28"]);
  assert.equal(parsePeriod({ range: "nonsense" }, "2026-12-10").range, "month");
});

test("longer ranges cross the new year", () => {
  assert.deepEqual(dates({ range: "last" }, "2027-01-15"), ["2026-12-01", "2026-12-31", "2026-11-01", "2026-11-30"]);
  assert.deepEqual(dates({ range: "3m" }, "2027-01-15"), ["2026-11-01", "2027-01-15", "2026-08-01", "2026-10-15"]);
  assert.deepEqual(dates({ range: "6m" }, "2026-12-31"), ["2026-07-01", "2026-12-31", "2026-01-01", "2026-06-30"]);
  assert.deepEqual(dates({ range: "year" }, "2028-02-29"), ["2028-01-01", "2028-02-29", "2027-01-01", "2027-02-28"]);
});

test("custom dates: same length before, swapped when reversed, bad ones fall back", () => {
  const want = ["2026-11-15", "2026-12-31", "2026-09-29", "2026-11-14"];
  assert.deepEqual(dates({ range: "custom", from: "2026-11-15", to: "2026-12-31" }, "2026-12-31"), want);
  assert.deepEqual(dates({ range: "custom", from: "2026-12-31", to: "2026-11-15" }, "2026-12-31"), want);
  assert.equal(parsePeriod({ range: "custom", from: "2026-02-30", to: "x" }, "2026-12-31").range, "month");
});

const builtIn = CATEGORIES.map((c) => ({ ...c, budgetPaise: null, state: "active" as const }));
const parseCategory = (value: unknown) => parseWith(value, builtIn);

test("parseCategory accepts a category or everything except rent", () => {
  assert.equal(parseCategory("food"), "food");
  assert.equal(parseCategory("-rent"), "-rent");
  for (const bad of ["crypto", "-food", undefined, ["food"]]) assert.equal(parseCategory(bad), "");
});

let n = 0;
const spend = (spentOn: string, category: string, sharePaise: number, groupId: string | null = null): Spend => ({
  id: String(n++), groupId, groupName: null, description: "x", category, spentOn, sharePaise, canOpen: true,
});

test("summarise adds up, compares and filters", () => {
  const period = parsePeriod({ range: "custom", from: "2026-12-01", to: "2026-12-14" }, "2026-12-31");
  const rows = [
    spend("2026-12-01", "rent", 100000),
    spend("2026-12-01", "food", 1000),
    spend("2026-12-07", "food", 3000), // 7 and 14 December are Mondays
    spend("2026-12-14", "groceries", 500, "g1"),
    spend("2026-11-30", "food", 2000),
  ];
  const all = summarise(rows, period, "", "");
  assert.equal(all.totalPaise, 104500);
  assert.equal(all.prevPaise, 2000);
  assert.equal(all.items.length, 4);
  assert.equal(all.days, 14);
  assert.deepEqual(all.byCategory, [
    { category: "rent", paise: 100000, prevPaise: 0 },
    { category: "food", paise: 4000, prevPaise: 2000 },
    { category: "groceries", paise: 500, prevPaise: 0 },
  ]);
  assert.equal(all.bars.length, 14);
  assert.equal(all.bars.reduce((sum, bar) => sum + bar.paise, 0), 104500);
  // Averages per weekday leave out rent and bills. Two Mondays: (3000 + 500) / 2. Two Tuesdays: 1000 / 2.
  assert.deepEqual(all.weekdays?.map((d) => d.paise), [1750, 500, 0, 0, 0, 0, 0]);
  assert.deepEqual(all.biggest.map((e) => e.sharePaise), [100000, 3000, 1000, 500]);

  assert.equal(summarise(rows, period, "", "-rent").totalPaise, 4500);
  const food = summarise(rows, period, "", "food");
  assert.deepEqual([food.totalPaise, food.prevPaise, food.byCategory.length], [4000, 2000, 3]);
  assert.equal(summarise(rows, period, "personal", "").totalPaise, 104000);
  assert.equal(summarise(rows, period, "g1", "").totalPaise, 500);
  assert.equal(summarise(rows, period, "", "rent").weekdays, null);
  assert.deepEqual(summarise([], period, "", "").byCategory, []);
});

test("bars are days, weeks, months or years, and never lose money", () => {
  const cases = [
    ["2026-12-01", "2026-12-31", 31, "day"],
    ["2026-10-01", "2026-12-31", 14, "week"],
    ["2026-01-01", "2026-12-31", 12, "month"],
    ["2020-05-10", "2026-12-31", 7, "year"],
  ] as const;
  for (const [from, to, count, unit] of cases) {
    const period = parsePeriod({ range: "custom", from, to }, "2026-12-31");
    const { bars, unit: got, totalPaise } = summarise([spend(from, "food", 100), spend(to, "food", 250)], period, "", "");
    assert.deepEqual([bars.length, got, bars[0].paise, bars[count - 1].paise, totalPaise], [count, unit, 100, 250, 350]);
  }
});

test("getSpending returns only my own share, inside the dates", async () => {
  const personal = { category: "food", description: "Mine" };
  await createPersonalExpense(a, { ...personal, amountPaise: 700, spentOn: "2026-12-01" });
  await createPersonalExpense(a, { ...personal, amountPaise: 900, spentOn: "2026-12-31" });
  await createPersonalExpense(a, { ...personal, amountPaise: 1, spentOn: "2027-01-01" });
  await createPersonalExpense(b, { ...personal, amountPaise: 5000, spentOn: "2026-12-05" });
  const groupId = await createGroup(a, "Flat");
  groupIds.push(groupId);
  const [row] = await db.select().from(groups).where(inArray(groups.id, [groupId]));
  await joinGroup(b, row.inviteToken!);
  const id = await createGroupExpense(b, groupId, {
    amountPaise: 1000, category: "bills", description: "Power", spentOn: "2026-12-08", paidBy: b, splitType: "exact",
    splits: [{ userId: a, sharePaise: 400, percentBp: null }, { userId: b, sharePaise: 600, percentBp: null }],
  });
  assert.ok(id);
  const rows = await getSpending(a, "2026-12-01", "2026-12-31");
  assert.deepEqual(rows.map((r) => [r.sharePaise, r.groupName]).sort(), [[400, "Flat"], [700, null], [900, null]].sort());
});
