import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { inArray } from "drizzle-orm";
import { db } from "../db/index.ts";
import { expenses, groups, users } from "../db/schema.ts";
import { CATEGORIES, type Category } from "../lib/categories.ts";
import { createGroupExpense, createPersonalExpense } from "../lib/expenses.ts";
import { createGroup, joinGroup } from "../lib/groups.ts";
import { searchSpending } from "../lib/insights.ts";
import { testAccount } from "./fixtures.ts";

const a = crypto.randomUUID();
const b = crypto.randomUUID();
let goa: string;
const list: Category[] = CATEGORIES.map(({ id, label, emoji }) => ({ id, label, emoji, budgetPaise: null, state: "active" }));
const find = async (text: string, who = a) => (await searchSpending(who, text, list)).map((row) => row.description);

before(async () => {
  await db.insert(users).values([
    { id: a, ...testAccount(), name: "Asha" },
    { id: b, ...testAccount(), name: "Ravi Kumar" },
  ]);
  const add = (who: string, description: string, amountPaise: number, category: string, spentOn: string) =>
    createPersonalExpense(who, { description, amountPaise, category, spentOn });
  await add(a, "Dinner at Dominos", 64000, "food", "2025-03-02");
  await add(a, "Lunch at dominos", 30000, "food", "2026-12-20");
  await add(a, "50% off_shirt", 99950, "shopping", "2026-11-01");
  await add(b, "Dominos, private to Ravi", 64000, "food", "2026-12-21");
  goa = await createGroup(a, "Goa Trip");
  const [group] = await db.select().from(groups).where(inArray(groups.id, [goa]));
  await joinGroup(b, group.inviteToken!);
  const split = (shares: [string, number][]) => shares.map(([userId, sharePaise]) => ({ userId, sharePaise, percentBp: null }));
  const shared = { category: "travel", spentOn: "2026-12-10", paidBy: b, splitType: "exact" as const };
  await createGroupExpense(b, goa, { ...shared, description: "Villa", amountPaise: 180000, splits: split([[a, 90000], [b, 90000]]) });
  await createGroupExpense(b, goa, { ...shared, description: "Ravi only", amountPaise: 5000, splits: split([[b, 5000]]) });
});

after(async () => {
  try {
    await db.delete(groups).where(inArray(groups.id, [goa]));
    await db.delete(expenses).where(inArray(expenses.createdBy, [a, b]));
    await db.delete(users).where(inArray(users.id, [a, b]));
  } finally {
    await db.$client.end();
  }
});

test("search looks through every month, newest first, in any letter case", async () => {
  assert.deepEqual(await find("DOMINOS"), ["Lunch at dominos", "Dinner at Dominos"]);
  assert.deepEqual(await find("  dominos   dinner "), ["Dinner at Dominos"]);
  assert.deepEqual(await find("dominos villa"), []);
  assert.deepEqual(await find("   "), []);
});

test("search finds a category, a group, who paid, and an amount or my share of it", async () => {
  assert.deepEqual(await find("food"), ["Lunch at dominos", "Dinner at Dominos"]);
  assert.deepEqual(await find("goa"), ["Villa"]);
  assert.deepEqual(await find("ravi"), ["Villa"]);
  assert.deepEqual(await find("1,800"), ["Villa"]);
  assert.deepEqual(await find("₹900"), ["Villa"]);
  assert.deepEqual(await find("₹ 900"), ["Villa"]);
  assert.deepEqual(await find("640"), ["Dinner at Dominos"]);
  assert.deepEqual(await find("999.50"), ["50% off_shirt"]);
});

test("search never shows someone else's expenses, and reads % and _ as plain characters", async () => {
  assert.ok(!(await find("dominos")).includes("Dominos, private to Ravi"));
  assert.deepEqual(await find("private", b), ["Dominos, private to Ravi"]);
  assert.deepEqual(await find("%"), ["50% off_shirt"]);
  assert.deepEqual(await find("_"), ["50% off_shirt"]);
  assert.deepEqual(await find("\\"), []);
  assert.deepEqual(await find("' or 1=1 --"), []);
});
