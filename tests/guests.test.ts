import { after, test } from "node:test";
import assert from "node:assert/strict";
import { eq, inArray } from "drizzle-orm";
import { db } from "../db/index.ts";
import { expenseSplits, expenses, groups, recurringExpenses, recurringSplits, settlements, users } from "../db/schema.ts";
import { createGroupExpense } from "../lib/expenses.ts";
import { addGuest, createGroup, getGroup, getGroupLedger, guestsToClaim, joinGroup, leaveGroup, removeMember } from "../lib/groups.ts";
import { getMyDebts } from "../lib/home.ts";
import { createRecurring } from "../lib/recurring.ts";
import { createSettlement } from "../lib/settlements.ts";
import { testAccount } from "./fixtures.ts";

process.env.RECURRING_ENABLED = "true";
const TODAY = "2026-12-01";
const ids: string[] = [];
const groupIds: string[] = [];

after(async () => {
  try {
    await db.delete(groups).where(inArray(groups.id, groupIds));
    await db.delete(users).where(inArray(users.id, ids));
  } finally {
    await db.$client.end();
  }
});

async function account(name: string) {
  const id = crypto.randomUUID();
  await db.insert(users).values({ id, ...testAccount(), name });
  ids.push(id);
  return id;
}

const tokenOf = async (id: string) => (await db.select().from(groups).where(eq(groups.id, id)))[0].inviteToken!;

async function guest(userId: string, group: string, name: string) {
  assert.equal(await addGuest(userId, group, name), null);
  const id = (await getGroup(userId, group))!.members.find((m) => m.name === name)!.id;
  ids.push(id);
  return id;
}

async function setup() {
  const asha = await account("Asha");
  const group = await createGroup(asha, "Goa");
  groupIds.push(group);
  return { asha, group, ravi: await guest(asha, group, "Ravi"), token: await tokenOf(group) };
}

const dinner = (paidBy: string, people: string[]) => ({
  amountPaise: 1000 * people.length,
  category: "food",
  description: "Dinner",
  spentOn: "2026-12-10",
  paidBy,
  splitType: "equal" as const,
  splits: people.map((userId) => ({ userId, sharePaise: 1000, percentBp: null })),
});

const netOf = async (viewer: string, group: string, id: string) =>
  (await getGroupLedger(viewer, group))!.net.find((n) => n.userId === id)?.paise ?? 0;

test("someone without an account can be added, split with and paid", async () => {
  const { asha, group, ravi, token } = await setup();
  assert.deepEqual((await getGroup(asha, group))!.members.map((m) => [m.name, m.guest]), [["Asha", false], ["Ravi", true]]);
  assert.ok(await createGroupExpense(asha, group, dinner(asha, [asha, ravi])));
  const [debt] = await getMyDebts(asha);
  assert.deepEqual([debt.name, debt.paise, debt.guest, debt.inviteToken], ["Ravi", 1000, true, token]);
  assert.ok(await createSettlement(asha, group, { fromUser: ravi, toUser: asha, amountPaise: 400, settledOn: "2026-12-11" }));
  assert.equal(await netOf(asha, group, ravi), -600);
});

test("only members can add someone, and not a name that is already there", async () => {
  const { asha, group } = await setup();
  const stranger = await account("Stranger");
  assert.ok(await addGuest(stranger, group, "Zoya"));
  assert.ok(await addGuest(asha, "nope", "Zoya"));
  assert.ok(await addGuest(asha, group, "ravi"));
  assert.equal((await getGroup(asha, group))!.members.length, 2);
});

test("claiming a name moves everything to the account and changes no balance", async () => {
  const { asha, group, ravi, token } = await setup();
  await createGroupExpense(asha, group, dinner(asha, [asha, ravi]));
  await createGroupExpense(asha, group, dinner(ravi, [asha, ravi]));
  await createGroupExpense(asha, group, dinner(asha, [ravi]));
  await createSettlement(asha, group, { fromUser: ravi, toUser: asha, amountPaise: 300, settledOn: "2026-12-11" });
  await createSettlement(asha, group, { fromUser: asha, toUser: ravi, amountPaise: 100, settledOn: "2026-12-11" });
  const rule = await createRecurring(asha, group, dinner(ravi, [asha, ravi]), { date: "2030-01-01", frequency: "monthly", endDate: null }, TODAY);
  assert.ok(rule.ok, JSON.stringify(rule));
  const before = await netOf(asha, group, ravi);
  assert.notEqual(before, 0);

  const real = await account("Ravi K");
  assert.deepEqual(await guestsToClaim(real, group), [{ id: ravi, name: "Ravi" }]);
  assert.equal(await joinGroup(real, token, ravi), group);

  assert.equal(await netOf(real, group, real), before);
  assert.deepEqual((await getGroup(real, group))!.members.map((m) => [m.id, m.guest]), [[asha, false], [real, false]]);
  assert.equal((await db.select().from(users).where(eq(users.id, ravi))).length, 0);
  const rules = await db.select().from(recurringExpenses).where(eq(recurringExpenses.groupId, group));
  assert.deepEqual(rules.map((r) => [r.paidBy, r.paused]), [[real, false]]);
  const shares = await db.select().from(recurringSplits).where(eq(recurringSplits.recurringId, rules[0].id));
  assert.deepEqual(shares.map((s) => s.userId).sort(), [asha, real].sort());
  for (const e of await db.select().from(expenses).where(eq(expenses.groupId, group))) {
    const splits = await db.select().from(expenseSplits).where(eq(expenseSplits.expenseId, e.id));
    assert.equal(splits.reduce((sum, s) => sum + s.sharePaise, 0), e.amountPaise);
  }
  assert.equal((await db.select().from(settlements).where(eq(settlements.fromUser, real))).length, 1);
});

test("only a guest of that group can be claimed, and only by someone new to it", async () => {
  const { asha, group, token } = await setup();
  const other = await setup();
  const real = await account("Ravi K");
  assert.equal(await joinGroup(real, token, asha), null);
  assert.equal(await joinGroup(real, token, other.ravi), null);
  assert.equal(await joinGroup(real, token, "nope"), null);
  assert.equal(await joinGroup(real, other.token.slice(1) + "x", other.ravi), null);
  assert.equal(await getGroup(real, group), null, "a refused claim must not join either");

  const ravi = (await getGroup(asha, group))!.members[1].id;
  assert.equal(await joinGroup(asha, token, ravi), null, "a member can't take over a guest");

  // Zoya was in the group before, so the two histories could clash.
  const zoya = await account("Zoya");
  await joinGroup(zoya, token);
  await createGroupExpense(zoya, group, dinner(zoya, [zoya, ravi]));
  await createSettlement(zoya, group, { fromUser: ravi, toUser: zoya, amountPaise: 1000, settledOn: "2026-12-11" });
  assert.equal(await leaveGroup(zoya, group, TODAY), true);
  assert.deepEqual(await guestsToClaim(zoya, group), []);
  assert.equal(await joinGroup(zoya, token, ravi), null);
  assert.equal(await joinGroup(zoya, token), group);
});

test("two people claiming one name: only the first gets it", async () => {
  const { asha, group, ravi, token } = await setup();
  await createGroupExpense(asha, group, dinner(asha, [asha, ravi]));
  const [one, two] = [await account("One"), await account("Two")];
  const joined = await Promise.all([joinGroup(one, token, ravi), joinGroup(two, token, ravi)]);
  assert.equal(joined.filter(Boolean).length, 1);
  assert.equal((await getGroup(asha, group))!.members.length, 2);
});

test("an expense added while a name is being claimed never leaves the sums wrong", async () => {
  for (let i = 0; i < 8; i++) {
    const { asha, group, ravi, token } = await setup();
    const real = await account("Ravi K");
    const [joined] = await Promise.all([
      joinGroup(real, token, ravi),
      createGroupExpense(asha, group, dinner(asha, [asha, ravi])),
      createGroupExpense(asha, group, dinner(ravi, [asha, ravi])),
    ]);
    assert.equal(joined, group);
    const ledger = (await getGroupLedger(asha, group))!;
    assert.equal(ledger.net.some((n) => n.userId === ravi), false);
    assert.equal(ledger.net.reduce((sum, n) => sum + n.paise, 0), 0);
  }
});

test("a guest never takes over the group, and removing one keeps the invite link", async () => {
  const { asha, group, ravi, token } = await setup();
  assert.equal(await removeMember(asha, group, ravi, TODAY), true);
  assert.equal(await tokenOf(group), token);
  await guest(asha, group, "Zoya");
  const real = await account("Real");
  await joinGroup(real, token);
  assert.equal(await leaveGroup(asha, group, TODAY), true);
  assert.equal((await getGroup(real, group))!.createdBy, real);
  assert.equal(await leaveGroup(real, group, TODAY), true);
  assert.equal(await tokenOf(group), null);
});

test("an account always has both a number and a password, or neither", async () => {
  await assert.rejects(db.insert(users).values({ name: "Half", phone: testAccount().phone }));
  await assert.rejects(db.insert(users).values({ name: "Half", passwordHash: "x" }));
});
