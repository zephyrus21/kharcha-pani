import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { inArray } from "drizzle-orm";
import { db } from "../db/index.ts";
import { expenses, income, users } from "../db/schema.ts";
import { createPersonalExpense } from "../lib/expenses.ts";
import { addIncome, getIncome, getSavings, incomeIn, parseIncomeInput, removeIncome, stopIncome } from "../lib/income.ts";
import { testAccount } from "./fixtures.ts";

const ids: string[] = [];

async function person() {
  const id = crypto.randomUUID();
  await db.insert(users).values({ id, ...testAccount() });
  ids.push(id);
  return id;
}

let a: string;
before(async () => {
  a = await person();
});

after(async () => {
  try {
    await db.delete(income).where(inArray(income.userId, ids));
    await db.delete(expenses).where(inArray(expenses.createdBy, ids));
    await db.delete(users).where(inArray(users.id, ids));
  } finally {
    await db.$client.end();
  }
});

const salary = (amountPaise: number, month: string, name = "Salary") => ({ name, amountPaise, month, monthly: true });
const perMonth = async (who: string, months: string[]) => {
  const rows = await getIncome(who);
  return months.map((month) => incomeIn(rows, month));
};

test("parseIncomeInput checks the amount, name and month", () => {
  const form = (values: Record<string, string>) => {
    const data = new FormData();
    for (const [key, value] of Object.entries({ name: " Salary ", amount: "85,000", month: "2026-12", repeat: "monthly", ...values })) data.set(key, value);
    return parseIncomeInput(data);
  };
  assert.deepEqual(form({}), { ok: true, value: { name: "Salary", amountPaise: 8500000, month: "2026-12", monthly: true } });
  const once = form({ repeat: "once" });
  assert.ok(once.ok && !once.value.monthly);
  const wrong: Record<string, string>[] = [{ amount: "0" }, { amount: "-5" }, { name: "  " }, { name: "x".repeat(61) }, { month: "2026-13" }, { month: "" }];
  for (const bad of wrong)
    assert.equal(form(bad).ok, false, JSON.stringify(bad));
});

test("a salary counts every month from its first, and a bonus only once", async () => {
  await addIncome(a, salary(100, "2026-10"));
  await addIncome(a, { name: "Bonus", amountPaise: 50, month: "2026-11", monthly: false });
  assert.deepEqual(await perMonth(a, ["2026-09", "2026-10", "2026-11", "2026-12", "2027-03"]), [0, 100, 150, 100, 100]);
});

test("a raise starts in its month and leaves earlier months alone", async () => {
  await addIncome(a, salary(130, "2026-12", "salary"));
  assert.deepEqual(await perMonth(a, ["2026-10", "2026-11", "2026-12", "2027-01"]), [100, 150, 130, 130]);
  await addIncome(a, salary(140, "2026-12"));
  assert.deepEqual(await perMonth(a, ["2026-11", "2026-12"]), [150, 140], "the same month again corrects it");
  await addIncome(a, salary(80, "2026-08"));
  assert.deepEqual(await perMonth(a, ["2026-08", "2026-09", "2026-10", "2026-12"]), [80, 80, 100, 140], "one for the past ends where the next starts");
});

test("two quick taps never count a salary twice", async () => {
  const b = await person();
  await Promise.all([addIncome(b, salary(100, "2026-12")), addIncome(b, salary(100, "2026-12")), addIncome(b, salary(100, "2026-12"))]);
  assert.deepEqual(await perMonth(b, ["2026-12"]), [100]);
});

test("stopping and deleting work only on my own", async () => {
  const [b, other] = [await person(), await person()];
  await addIncome(b, salary(100, "2026-10"));
  const [{ id }] = await getIncome(b);
  await stopIncome(other, id, "2026-11");
  await removeIncome(other, id);
  await removeIncome(b, "nope");
  assert.deepEqual(await perMonth(b, ["2026-12"]), [100]);
  await stopIncome(b, id, "2026-09");
  assert.deepEqual(await perMonth(b, ["2026-12"]), [100], "can't end before it starts");
  await stopIncome(b, id, "2026-11");
  assert.deepEqual(await perMonth(b, ["2026-11", "2026-12"]), [100, 0]);
  await removeIncome(b, id);
  assert.deepEqual(await getIncome(b), []);
});

test("getSavings sets each month's income against my spending, newest first", async () => {
  const b = await person();
  assert.deepEqual(await getSavings(b, [], "2026-12"), []);
  await addIncome(b, salary(1000, "2026-10"));
  const spend = (spentOn: string, amountPaise: number) => createPersonalExpense(b, { amountPaise, category: "food", description: "x", spentOn });
  await spend("2026-09-30", 999);
  await spend("2026-10-01", 200);
  await spend("2026-10-31", 50);
  await spend("2026-12-31", 1500);
  await spend("2027-01-01", 999);
  const rows = await getIncome(b);
  assert.deepEqual(await getSavings(b, rows, "2026-12"), [
    { month: "2026-12", incomePaise: 1000, spentPaise: 1500 },
    { month: "2026-11", incomePaise: 1000, spentPaise: 0 },
    { month: "2026-10", incomePaise: 1000, spentPaise: 250 },
  ]);
  assert.deepEqual(await getSavings(b, rows, "2026-09"), [], "nothing before it starts");
  assert.equal((await getSavings(b, rows, "2029-12")).length, 12);
});
