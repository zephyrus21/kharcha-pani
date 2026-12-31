import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { inArray, eq } from "drizzle-orm";
import { db } from "../db/index.ts";
import { expenseSplits, expenses, users } from "../db/schema.ts";
import {
  createPersonalExpense,
  deletePersonalExpense,
  getMonth,
  getPersonalExpense,
  updatePersonalExpense,
} from "../lib/expenses.ts";
import type { ExpenseInput } from "../lib/expense-input.ts";
import { testAccount } from "./fixtures.ts";

const userA = crypto.randomUUID();
const userB = crypto.randomUUID();
const ids = [userA, userB];

function input(overrides: Partial<ExpenseInput> = {}): ExpenseInput {
  return {
    amountPaise: 1000,
    category: "food",
    description: "Test",
    spentOn: "2026-03-15",
    ...overrides,
  };
}

before(async () => {
  await db.insert(users).values([
    { id: userA, ...testAccount(), name: "A" },
    { id: userB, ...testAccount(), name: "B" },
  ]);
});

after(async () => {
  try {
    await db.delete(expenses).where(inArray(expenses.createdBy, ids));
    await db.delete(users).where(inArray(users.id, ids));
  } finally {
    await db.$client.end();
  }
});

test("create stores one split equal to the amount", async () => {
  const id = await createPersonalExpense(userA, input({ amountPaise: 1250 }));
  const row = await getPersonalExpense(userA, id);
  assert.equal(row?.amountPaise, 1250);

  const splits = await db.select().from(expenseSplits).where(eq(expenseSplits.expenseId, id));
  assert.equal(splits.length, 1);
  assert.equal(splits[0].userId, userA);
  assert.equal(splits[0].sharePaise, 1250);
});

test("update changes the amount and its split together", async () => {
  const id = await createPersonalExpense(userA, input({ amountPaise: 1000 }));
  const prior = await getPersonalExpense(userA, id);

  assert.equal(await updatePersonalExpense(userA, id, input({ amountPaise: 2000, description: "Edited" })), true);

  const row = await getPersonalExpense(userA, id);
  assert.equal(row?.amountPaise, 2000);
  assert.equal(row?.description, "Edited");
  assert.ok(row && prior && row.updatedAt.getTime() >= prior.updatedAt.getTime());

  const [split] = await db.select().from(expenseSplits).where(eq(expenseSplits.expenseId, id));
  assert.equal(split.sharePaise, 2000);
});

test("another user cannot get, update or delete it", async () => {
  const id = await createPersonalExpense(userA, input({ amountPaise: 3000, description: "Mine" }));

  assert.equal(await getPersonalExpense(userB, id), null);
  assert.equal(await updatePersonalExpense(userB, id, input({ amountPaise: 1, description: "Hijacked" })), false);
  assert.equal(await deletePersonalExpense(userB, id), false);

  const row = await getPersonalExpense(userA, id);
  assert.equal(row?.amountPaise, 3000);
  assert.equal(row?.description, "Mine");
});

test("malformed id returns null or false", async () => {
  assert.equal(await getPersonalExpense(userA, "not-a-uuid"), null);
  assert.equal(await updatePersonalExpense(userA, "not-a-uuid", input()), false);
  assert.equal(await deletePersonalExpense(userA, "'; drop table expense; --"), false);
});

test("getMonth sums only my splits inside the month", async () => {
  await createPersonalExpense(userA, input({ amountPaise: 100, category: "food", spentOn: "2026-11-30" }));
  await createPersonalExpense(userA, input({ amountPaise: 200, category: "food", spentOn: "2026-12-01" }));
  await createPersonalExpense(userA, input({ amountPaise: 400, category: "transport", spentOn: "2026-12-31" }));
  await createPersonalExpense(userA, input({ amountPaise: 800, category: "food", spentOn: "2027-01-01" }));
  await createPersonalExpense(userB, input({ amountPaise: 5000, category: "food", spentOn: "2026-12-15" }));

  const month = await getMonth(userA, "2026-12");
  assert.equal(month.totalPaise, 600);
  assert.deepEqual(month.byCategory, [
    { category: "transport", paise: 400 },
    { category: "food", paise: 200 },
  ]);
  assert.deepEqual(
    month.items.map((item) => [item.spentOn, item.sharePaise]),
    [
      ["2026-12-31", 400],
      ["2026-12-01", 200],
    ],
  );
});

test("delete removes the splits too", async () => {
  const id = await createPersonalExpense(userA, input({ amountPaise: 700 }));

  assert.equal(await deletePersonalExpense(userA, id), true);
  assert.equal(await getPersonalExpense(userA, id), null);

  const splits = await db.select().from(expenseSplits).where(eq(expenseSplits.expenseId, id));
  assert.equal(splits.length, 0);
});
