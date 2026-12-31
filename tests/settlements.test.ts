import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { eq, inArray, or } from "drizzle-orm";
import { db } from "../db/index.ts";
import { expenses, groups, settlements, users } from "../db/schema.ts";
import { createGroupExpense, getMonth } from "../lib/expenses.ts";
import { createGroup, getGroupLedger, joinGroup, getGroup, listGroups } from "../lib/groups.ts";
import { parseSettlementInput } from "../lib/settlement-input.ts";
import { createSettlement, deleteSettlement } from "../lib/settlements.ts";
import { computeSplits, type Split } from "../lib/split.ts";
import { testAccount } from "./fixtures.ts";

const [a, b, c, outsider] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
const ids = [a, b, c, outsider];

// Creates a group with a, b and c as members (outsider is not in it).
async function newGroup(name: string): Promise<string> {
  const id = await createGroup(a, name);
  const group = await getGroup(a, id);
  assert.ok(group?.inviteToken);
  assert.equal(await joinGroup(b, group.inviteToken), id);
  assert.equal(await joinGroup(c, group.inviteToken), id);
  return id;
}

async function addExpense(
  groupId: string,
  paidBy: string,
  amountPaise: number,
  splitType: "equal" | "exact",
  entries: { userId: string; value: number }[],
): Promise<void> {
  const result = computeSplits(splitType, amountPaise, entries);
  assert.ok(result.ok);
  const id = await createGroupExpense(a, groupId, {
    amountPaise,
    category: "food",
    description: "Dinner",
    spentOn: "2026-09-01",
    paidBy,
    splitType,
    splits: result.splits as Split[],
  });
  assert.ok(id);
}

// a pays 90.00 split equally, b pays 40.00 split 10.00 to a and 30.00 to c.
// Paid: a 90, b 40. Owed: a 40, b 30, c 60. Nets: a +50, b +10, c -60.
// Suggested: c pays a 50.00 and c pays b 10.00.
async function unevenGroup(name: string): Promise<string> {
  const groupId = await newGroup(name);
  await addExpense(groupId, a, 9000, "equal", [
    { userId: a, value: 0 },
    { userId: b, value: 0 },
    { userId: c, value: 0 },
  ]);
  await addExpense(groupId, b, 4000, "exact", [
    { userId: a, value: 1000 },
    { userId: c, value: 3000 },
  ]);
  return groupId;
}

function settle(groupId: string, from: string, to: string, amountPaise: number, by: string = a) {
  return createSettlement(by, groupId, { fromUser: from, toUser: to, amountPaise, settledOn: "2026-09-02" });
}

async function netPaiseOf(userId: string, groupId: string): Promise<number | undefined> {
  return (await listGroups(userId)).find((g) => g.id === groupId)?.netPaise;
}

before(async () => {
  await db.insert(users).values(ids.map((id) => ({ id, ...testAccount() })));
});

after(async () => {
  try {
    // Payments reference users without cascade, so they go before the users. Their group cascade covers the rest.
    await db
      .delete(settlements)
      .where(or(inArray(settlements.createdBy, ids), inArray(settlements.fromUser, ids), inArray(settlements.toUser, ids)));
    await db.delete(expenses).where(inArray(expenses.createdBy, ids));
    await db.delete(groups).where(inArray(groups.createdBy, ids));
    await db.delete(users).where(inArray(users.id, ids));
  } finally {
    await db.$client.end();
  }
});

test("paying every suggested debt settles the group in the ledger and in listGroups", async () => {
  const groupId = await unevenGroup("Settle all");
  const before = await getGroupLedger(a, groupId);
  assert.ok(before);
  assert.deepEqual(before.debts, [
    { from: c, to: a, paise: 5000 },
    { from: c, to: b, paise: 1000 },
  ]);
  assert.equal(await netPaiseOf(a, groupId), 5000);
  assert.equal(await netPaiseOf(b, groupId), 1000);
  assert.equal(await netPaiseOf(c, groupId), -6000);

  assert.ok(await settle(groupId, c, a, 5000, c));
  assert.ok(await settle(groupId, c, b, 1000, c));

  const after = await getGroupLedger(b, groupId);
  assert.deepEqual(after?.debts, []);
  assert.deepEqual(after?.net.map((n) => n.paise), [0, 0, 0]);
  for (const userId of [a, b, c]) assert.equal(await netPaiseOf(userId, groupId), 0);
});

test("a partial payment reduces the debt by exactly that amount; an overpayment flips who owes whom", async () => {
  const partial = await unevenGroup("Partial");
  assert.ok(await settle(partial, c, a, 2000, c));
  assert.deepEqual((await getGroupLedger(a, partial))?.debts, [
    { from: c, to: a, paise: 3000 },
    { from: c, to: b, paise: 1000 },
  ]);

  const over = await unevenGroup("Overpaid");
  assert.ok(await settle(over, c, a, 6000, c));
  assert.deepEqual((await getGroupLedger(a, over))?.debts, [{ from: a, to: b, paise: 1000 }]);
  assert.equal(await netPaiseOf(a, over), -1000);
  assert.equal(await netPaiseOf(c, over), 0);
});

test("deleting a payment restores the previous balances", async () => {
  const groupId = await unevenGroup("Undo");
  const before = await getGroupLedger(a, groupId);
  const id = await settle(groupId, c, a, 5000, c);
  assert.ok(id);
  assert.equal((await getGroupLedger(a, groupId))?.settlements.length, 1);

  // Any member may delete, not only the one who recorded it.
  assert.equal(await deleteSettlement(b, id), groupId);

  const after = await getGroupLedger(a, groupId);
  assert.deepEqual(after?.net, before?.net);
  assert.deepEqual(after?.debts, before?.debts);
  assert.deepEqual(after?.settlements, []);
  assert.equal(await deleteSettlement(a, id), null);
});

test("an outsider cannot create, delete or see payments; bad parties are refused and nothing is written", async () => {
  const groupId = await unevenGroup("Private payments");
  const id = await settle(groupId, c, a, 1000, c);
  assert.ok(id);
  const valid = { fromUser: c, toUser: a, amountPaise: 100, settledOn: "2026-09-02" };

  assert.equal(await createSettlement(outsider, groupId, valid), null);
  assert.equal(await deleteSettlement(outsider, id), null);
  assert.equal(await getGroupLedger(outsider, groupId), null);
  assert.equal((await listGroups(outsider)).some((g) => g.id === groupId), false);

  assert.equal(await createSettlement(a, groupId, { ...valid, fromUser: outsider }), null);
  assert.equal(await createSettlement(a, groupId, { ...valid, toUser: outsider }), null);
  assert.equal(await createSettlement(a, groupId, { ...valid, fromUser: a, toUser: a }), null);
  assert.equal(await createSettlement(a, "not-a-uuid", valid), null);
  assert.equal(await deleteSettlement(a, "not-a-uuid"), null);

  const rows = await db.select().from(settlements).where(eq(settlements.groupId, groupId));
  assert.equal(rows.length, 1);
  assert.equal((await getGroupLedger(a, groupId))?.settlements.length, 1);
});

test("the database rejects a payment to the same person and a zero amount", async () => {
  const groupId = await newGroup("Constraints");
  const base = { groupId, createdBy: a, settledOn: "2026-09-02" };
  await assert.rejects(db.insert(settlements).values({ ...base, fromUser: a, toUser: a, amountPaise: 100 }));
  await assert.rejects(db.insert(settlements).values({ ...base, fromUser: a, toUser: b, amountPaise: 0 }));
});

test("a payment does not change getMonth", async () => {
  const groupId = await unevenGroup("Month");
  const before = await getMonth(a, "2026-09");
  assert.ok(await settle(groupId, c, a, 5000, c));
  assert.deepEqual(await getMonth(a, "2026-09"), before);
});

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};

test("parseSettlementInput returns trimmed IDs with integer paise", () => {
  assert.deepEqual(
    parseSettlementInput(form({ from: a, to: b, amount: " 1,250.50 ", settledOn: "2026-12-31" })),
    { ok: true, value: { fromUser: a, toUser: b, amountPaise: 125050, settledOn: "2026-12-31" } },
  );
});

test("parseSettlementInput reports each error with its exact message", () => {
  const valid = { from: a, to: b, amount: "1250", settledOn: "2026-12-31" };
  const missing = { ok: false, error: "Choose who paid and who received." };
  const same = { ok: false, error: "Choose two different people." };
  const amount = { ok: false, error: "Enter a valid amount, like 1250 or 99.50." };
  const date = { ok: false, error: "Enter a valid date." };

  assert.deepEqual(parseSettlementInput(form({ ...valid, from: "" })), missing);
  assert.deepEqual(parseSettlementInput(form({ amount: "1250", settledOn: "2026-12-31" })), missing);
  assert.deepEqual(parseSettlementInput(form({ ...valid, to: a })), same);
  assert.deepEqual(parseSettlementInput(form({ ...valid, amount: "0" })), amount);
  assert.deepEqual(parseSettlementInput(form({ ...valid, amount: "" })), amount);
  assert.deepEqual(parseSettlementInput(form({ ...valid, settledOn: "2026-02-30" })), date);
  assert.deepEqual(parseSettlementInput(form({ ...valid, settledOn: "" })), date);
});
