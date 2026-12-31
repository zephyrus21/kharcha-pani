import { after, test } from "node:test";
import assert from "node:assert/strict";
import { eq, inArray } from "drizzle-orm";
import { db } from "../db/index.ts";
import { expenses, groups, users } from "../db/schema.ts";
import { getOwnDetails, setMonthlyBudget } from "../lib/accounts.ts";
import { createGroupExpense, createPersonalExpense } from "../lib/expenses.ts";
import { createGroup, joinGroup } from "../lib/groups.ts";
import { getFrequent, getLatest, getMyDebts, pickTip } from "../lib/home.ts";
import { createSettlement } from "../lib/settlements.ts";
import { testAccount } from "./fixtures.ts";

const ids: string[] = [];
const groupIds: string[] = [];

async function person(name: string) {
  const id = crypto.randomUUID();
  await db.insert(users).values({ id, ...testAccount(), name });
  ids.push(id);
  return id;
}

async function group(name: string, creator: string, ...others: string[]) {
  const id = await createGroup(creator, name);
  groupIds.push(id);
  const [row] = await db.select().from(groups).where(eq(groups.id, id));
  for (const other of others) await joinGroup(other, row.inviteToken!);
  return id;
}

const shared = (paidBy: string, description: string, shares: [string, number][]) => ({
  amountPaise: shares.reduce((total, [, paise]) => total + paise, 0),
  category: "food",
  description,
  spentOn: "2026-12-20",
  paidBy,
  splitType: "exact" as const,
  splits: shares.map(([userId, sharePaise]) => ({ userId, sharePaise, percentBp: null })),
});

after(async () => {
  try {
    await db.delete(groups).where(inArray(groups.id, groupIds));
    await db.delete(expenses).where(inArray(expenses.createdBy, ids));
    await db.delete(users).where(inArray(users.id, ids));
  } finally {
    await db.$client.end();
  }
});

test("pickTip names the biggest real rise, and stays quiet otherwise", () => {
  const rows = [
    { category: "rent", paise: 2000000, prevPaise: 1000000 },
    { category: "food", paise: 140000, prevPaise: 100000 },
    { category: "fun", paise: 30000, prevPaise: 5000 },
    { category: "travel", paise: 900000, prevPaise: 0 },
  ];
  assert.deepEqual(pickTip(rows, "2026-12-22"), { category: "food", risePaise: 40000, percent: 40 });
  assert.equal(pickTip(rows, "2026-12-04"), null);
  assert.equal(pickTip([{ category: "food", paise: 110000, prevPaise: 100000 }], "2026-12-22"), null);
});

test("the budget can be set, changed and removed, and a bad one changes nothing", async () => {
  const me = await person("Asha");
  assert.equal((await getOwnDetails(me)).monthlyBudgetPaise, null);
  assert.equal(await setMonthlyBudget(me, "32,000"), true);
  assert.equal((await getOwnDetails(me)).monthlyBudgetPaise, 3200000);
  for (const bad of ["0", "-5", "lots"]) assert.equal(await setMonthlyBudget(me, bad), false);
  assert.equal((await getOwnDetails(me)).monthlyBudgetPaise, 3200000);
  assert.equal(await setMonthlyBudget(me, " "), true);
  assert.equal((await getOwnDetails(me)).monthlyBudgetPaise, null);
});

test("getFrequent finds repeated personal expenses with the latest amount", async () => {
  const [me, other] = [await person("Asha"), await person("Ravi")];
  const add = (who: string, description: string, amountPaise: number, spentOn: string) =>
    createPersonalExpense(who, { description, amountPaise, category: "food", spentOn });
  await add(me, "Chai", 1500, "2026-12-01");
  await add(me, "Lunch", 18000, "2026-12-03");
  await add(me, "chai", 2000, "2026-12-10");
  await add(me, "Chai", 1500, "2026-12-05");
  await add(me, "Lunch", 17000, "2026-12-02");
  for (const day of ["01", "02", "03", "04"]) await add(me, "Milk", 6400, `2026-12-${day}`);
  await add(me, "Cake", 50000, "2026-12-09");
  await add(me, "Old", 100, "2026-09-01");
  await add(me, "Old", 100, "2026-09-02");
  await add(other, "Cake", 50000, "2026-12-09");
  const found = await getFrequent(me, "2026-12-22", ["food"]);
  assert.deepEqual(await getFrequent(me, "2026-12-22", ["fun"]), []);
  assert.deepEqual(found.map((f) => [f.description, f.amountPaise, f.times]), [["chai", 2000, 3], ["Lunch", 18000, 2], ["Milk", 6400, 4]]);
});

test("getMyDebts covers every group I am in, and only debts that involve me", async () => {
  const [me, ravi, zed] = [await person("Asha"), await person("Ravi"), await person("Zed")];
  const goa = await group("Goa", ravi, me, zed);
  const flat = await group("Flat", me, zed);
  const secret = await group("Secret", ravi, zed);
  await createGroupExpense(ravi, goa, shared(ravi, "Villa", [[me, 90000], [zed, 10000]]));
  await createGroupExpense(me, flat, shared(me, "Wifi", [[zed, 34000], [me, 100]]));
  await createGroupExpense(ravi, secret, shared(ravi, "Hidden", [[zed, 5000]]));
  const debts = await getMyDebts(me);
  assert.deepEqual(debts.map((d) => [d.name, d.groupName, d.iOwe, d.paise]), [["Ravi", "Goa", true, 90000], ["Zed", "Flat", false, 34000]]);
  await createSettlement(me, goa, { fromUser: me, toUser: ravi, amountPaise: 90000, settledOn: "2026-12-21" });
  assert.deepEqual((await getMyDebts(me)).map((d) => d.name), ["Zed"]);
});

test("getLatest shows what was added last, by whom, and payments with me", async () => {
  const [me, ravi, zed] = [await person("Asha"), await person("Ravi"), await person("Zed")];
  const goa = await group("Goa", ravi, me, zed);
  await createPersonalExpense(me, { description: "Milk", amountPaise: 6400, category: "groceries", spentOn: "2026-12-22" });
  await createGroupExpense(ravi, goa, shared(ravi, "Pizza", [[me, 10000], [ravi, 10000]]));
  await createGroupExpense(ravi, goa, shared(ravi, "Not mine", [[zed, 10000]]));
  await createGroupExpense(me, goa, shared(me, "Gift", [[zed, 70000]]));
  await createSettlement(me, goa, { fromUser: me, toUser: ravi, amountPaise: 5000, settledOn: "2026-12-21" });
  await createSettlement(zed, goa, { fromUser: zed, toUser: ravi, amountPaise: 100, settledOn: "2026-12-21" });
  const latest = await getLatest(me);
  assert.deepEqual(
    latest.map((x) => (x.kind === "expense" ? [x.description, x.addedBy, x.paise] : [x.receiver, x.fromMe, x.paise])),
    [["Ravi", true, 5000], ["Gift", null, 70000], ["Pizza", "Ravi", 10000], ["Milk", null, 6400]],
  );
});
