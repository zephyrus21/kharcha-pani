import { after, test } from "node:test";
import assert from "node:assert/strict";
import { eq, inArray } from "drizzle-orm";
import { db } from "../db/index.ts";
import { groups, recurringExpenses, users } from "../db/schema.ts";
import { createGroupExpense, deleteGroupExpense, getMonth, updateGroupExpense } from "../lib/expenses.ts";
import { createGroup, getGroup, getGroupLedger, getInvite, joinGroup, leaveGroup, listGroupOptions, listGroups, removeMember, setHidden, setInvite } from "../lib/groups.ts";
import { getSpending } from "../lib/insights.ts";
import { createDue, createRecurring, setRecurringPaused } from "../lib/recurring.ts";
import { createSettlement, deleteSettlement } from "../lib/settlements.ts";
import { testAccount } from "./fixtures.ts";

process.env.RECURRING_ENABLED = "true";
const TODAY = "2029-12-01";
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

const tokenOf = async (id: string) => (await db.select().from(groups).where(eq(groups.id, id)))[0].inviteToken;

// A creator, a friend and a third member.
async function setup() {
  const people = ["Creator", "Friend", "Third"].map((name) => ({ id: crypto.randomUUID(), ...testAccount(), name }));
  await db.insert(users).values(people);
  const [creator, friend, third] = people.map((p) => p.id);
  ids.push(creator, friend, third);
  const group = await createGroup(creator, "Flat");
  groupIds.push(group);
  const token = (await tokenOf(group))!;
  await joinGroup(friend, token);
  await joinGroup(third, token);
  return { creator, friend, third, group, token };
}

// Paid by one person and split between the listed ones.
const dinner = (paidBy: string, people: string[]) => ({
  amountPaise: 1000 * people.length,
  category: "food",
  description: "Dinner",
  spentOn: "2026-12-10",
  paidBy,
  splitType: "equal" as const,
  splits: people.map((userId) => ({ userId, sharePaise: 1000, percentBp: null })),
});

test("only the creator can remove someone, and never themselves", async () => {
  const { creator, friend, third, group } = await setup();
  assert.equal(await removeMember(friend, group, third, TODAY), false);
  assert.equal(await removeMember(third, group, third, TODAY), false);
  assert.equal(await removeMember(creator, group, creator, TODAY), false);
  assert.equal(await removeMember(creator, group, crypto.randomUUID(), TODAY), false);
  assert.equal(await removeMember(creator, "nope", friend, TODAY), false);
  const other = await setup();
  assert.equal(await removeMember(other.creator, group, friend, TODAY), false);
  assert.equal((await getGroup(creator, group))?.members.length, 3);
});

test("someone who owes or is owed can't be removed until they settle", async () => {
  const { creator, friend, third, group } = await setup();
  await createGroupExpense(creator, group, dinner(creator, [creator, friend]));
  await createGroupExpense(creator, group, dinner(third, [creator, third]));
  assert.equal(await removeMember(creator, group, friend, TODAY), false);
  assert.equal(await removeMember(creator, group, third, TODAY), false);
  assert.ok(await createSettlement(friend, group, { fromUser: friend, toUser: creator, amountPaise: 1000, settledOn: "2026-12-11" }));
  assert.equal(await removeMember(creator, group, friend, TODAY), true);
  assert.equal(await removeMember(creator, group, friend, TODAY), false);
  assert.deepEqual((await getGroup(creator, group))?.members.map((m) => m.name), ["Creator", "Third"]);
});

test("a removed person loses access and the old link, but keeps their name and their own spending", async () => {
  const { creator, friend, group, token } = await setup();
  await createGroupExpense(creator, group, dinner(friend, [friend]));
  assert.equal(await removeMember(creator, group, friend, TODAY), true);
  assert.equal(await getGroup(friend, group), null);
  assert.equal(await getGroupLedger(friend, group), null);
  assert.equal(await getInvite(token), null);
  assert.equal(await joinGroup(friend, token), null);
  assert.ok(await tokenOf(group));
  assert.equal((await getGroupLedger(creator, group))?.names[friend], "Friend");
  const month = await getMonth(friend, "2026-12");
  assert.deepEqual([month.totalPaise, month.items[0].canOpen], [1000, false]);
  assert.equal((await getSpending(friend, "2026-12-01", "2026-12-31"))[0].canOpen, false);
  await joinGroup(friend, (await tokenOf(group))!);
  assert.equal((await getGroup(friend, group))?.members.length, 3);
});

test("a link that was off stays off", async () => {
  const { creator, friend, group } = await setup();
  await setInvite(creator, group, "revoke");
  assert.equal(await removeMember(creator, group, friend, TODAY), true);
  assert.equal(await tokenOf(group), null);
});

test("expenses and payments of a removed person are locked, so their balance stays at zero", async () => {
  const { creator, friend, third, group } = await setup();
  const shared = (await createGroupExpense(creator, group, dinner(creator, [creator, friend])))!;
  const other = (await createGroupExpense(creator, group, dinner(creator, [creator, third])))!;
  const payment = (await createSettlement(friend, group, { fromUser: friend, toUser: creator, amountPaise: 1000, settledOn: "2026-12-11" }))!;
  assert.equal(await removeMember(creator, group, friend, TODAY), true);

  assert.equal(await updateGroupExpense(creator, shared, dinner(creator, [creator, third])), false);
  assert.equal(await deleteGroupExpense(creator, shared), false);
  assert.equal(await deleteSettlement(creator, payment), null);
  assert.equal(await createGroupExpense(creator, group, dinner(creator, [creator, friend])), null);
  const net = (await getGroupLedger(creator, group))!.net;
  assert.equal(net.find((n) => n.userId === friend)?.paise, 0);

  assert.equal(await updateGroupExpense(creator, other, dinner(third, [creator, third])), true);
  assert.equal(await deleteGroupExpense(third, other), true);
});

test("their repeating expenses are paused and can't be resumed as they are", async () => {
  const { creator, friend, third, group } = await setup();
  const schedule = { frequency: "monthly" as const, date: "2030-01-01", endDate: null };
  const make = async (people: string[]) => {
    const made = await createRecurring(creator, group, dinner(creator, people), schedule, "2029-12-01");
    assert.ok(made.ok);
    return made.id;
  };
  const [withFriend, without] = [await make([creator, friend]), await make([creator, third])];
  assert.equal(await removeMember(creator, group, friend, TODAY), true);
  const paused = async (id: string) =>
    (await db.select().from(recurringExpenses).where(eq(recurringExpenses.id, id)))[0].paused;
  assert.deepEqual([await paused(withFriend), await paused(without)], [true, false]);
  assert.equal(await setRecurringPaused(creator, withFriend, false, "2029-12-01"), false);
  assert.equal(await paused(withFriend), true);
});

test("removing someone while an expense with them is being added never leaves them with a balance", async () => {
  for (let i = 0; i < 8; i++) {
    const { creator, friend, group } = await setup();
    const [added, removed] = await Promise.all([
      createGroupExpense(creator, group, dinner(creator, [creator, friend])),
      removeMember(creator, group, friend, TODAY),
    ]);
    assert.notEqual(added !== null, removed, "exactly one of the two may succeed");
  }
});

test("a repeating expense that is already due counts before someone can be removed", async () => {
  const { creator, friend, group } = await setup();
  const made = await createRecurring(creator, group, dinner(creator, [creator, friend]),
    { frequency: "monthly", date: "2029-12-01", endDate: null }, "2029-11-30");
  assert.ok(made.ok);
  assert.equal(await removeMember(creator, group, friend, TODAY), false);
  assert.equal((await getGroupLedger(creator, group))!.net.find((n) => n.userId === friend)?.paise, -1000);
});

test("the daily job running at the same moment never leaves a removed person with a balance", async () => {
  for (let i = 0; i < 8; i++) {
    const { creator, friend, group } = await setup();
    const made = await createRecurring(creator, group, dinner(creator, [creator, friend]),
      { frequency: "yearly", date: "2029-12-01", endDate: null }, "2029-11-30");
    assert.ok(made.ok);
    const [, removed] = await Promise.all([
      db.transaction((tx) => createDue(tx, made.id, TODAY)),
      removeMember(creator, group, friend, TODAY),
    ]);
    assert.equal(removed, false);
    assert.equal((await getGroupLedger(creator, group))!.items.length, 1);
  }
});

test("deleting an expense while its people change never touches a removed person", async () => {
  for (let i = 0; i < 8; i++) {
    const { creator, friend, third, group } = await setup();
    const id = (await createGroupExpense(creator, group, dinner(creator, [creator, third])))!;
    await createSettlement(creator, group, { fromUser: creator, toUser: friend, amountPaise: 1000, settledOn: "2026-12-11" });
    // The payment leaves the friend owing 1000, and the edit makes them square, so removal succeeds only after it.
    await Promise.all([
      updateGroupExpense(creator, id, dinner(friend, [creator, friend])),
      deleteGroupExpense(third, id),
      removeMember(creator, group, friend, TODAY),
    ]);
    const isMember = (await getGroup(creator, group))!.members.some((m) => m.id === friend);
    const net = (await getGroupLedger(creator, group))!.net.find((n) => n.userId === friend)?.paise ?? 0;
    assert.ok(isMember || net === 0);
  }
});

const creatorOf = async (id: string) => (await db.select().from(groups).where(eq(groups.id, id)))[0].createdBy;

test("anyone who is settled up can leave, and the invite link stays the same", async () => {
  const { creator, friend, third, group, token } = await setup();
  await createGroupExpense(creator, group, dinner(creator, [creator, friend]));
  assert.equal(await leaveGroup(friend, group, TODAY), false);
  assert.equal(await leaveGroup(creator, group, TODAY), false, "someone who is owed can't leave either");
  assert.equal(await leaveGroup(third, group, TODAY), true);
  assert.equal(await leaveGroup(third, group, TODAY), false);
  assert.equal(await getGroup(third, group), null);
  assert.equal(await tokenOf(group), token);
  assert.equal(await creatorOf(group), creator);
  assert.equal(await leaveGroup(friend, "nope", TODAY), false);
  assert.equal(await leaveGroup(crypto.randomUUID(), group, TODAY), false);
});

test("when the creator leaves, the longest-standing member takes over, and the last one out turns off the link", async () => {
  const { creator, friend, third, group } = await setup();
  assert.equal(await leaveGroup(creator, group, TODAY), true);
  assert.equal(await creatorOf(group), friend);
  assert.equal(await removeMember(creator, group, third, TODAY), false);
  assert.equal(await removeMember(friend, group, third, TODAY), true);
  assert.equal(await leaveGroup(friend, group, TODAY), true);
  assert.equal(await tokenOf(group), null);
});

test("leaving pauses repeating expenses with that person", async () => {
  const { creator, friend, group } = await setup();
  const made = await createRecurring(creator, group, dinner(creator, [creator, friend]), { frequency: "monthly", date: "2030-01-01", endDate: null }, TODAY);
  assert.ok(made.ok);
  assert.equal(await leaveGroup(friend, group, TODAY), true);
  assert.equal((await db.select().from(recurringExpenses).where(eq(recurringExpenses.id, made.id)))[0].paused, true);
});

test("people leaving, being removed and adding expenses at the same moment never break the group", async () => {
  for (let i = 0; i < 8; i++) {
    const { creator, friend, third, group } = await setup();
    const [added] = await Promise.all([
      createGroupExpense(third, group, dinner(third, [third, friend])),
      leaveGroup(creator, group, TODAY),
      leaveGroup(friend, group, TODAY),
      removeMember(creator, group, friend, TODAY),
    ]);
    const left = (await getGroup(third, group))!.members.map((m) => m.id);
    assert.ok(left.includes(await creatorOf(group)), "the creator is still in the group");
    assert.equal(added !== null, left.includes(friend), "a person with a balance is still in the group");
  }
});

test("hiding a group changes only my own list", async () => {
  const { creator, friend, group } = await setup();
  const hidden = async (who: string) => [(await listGroups(who))[0].hidden, (await listGroupOptions(who))[0].hidden, (await getGroup(who, group))!.hidden];
  await setHidden(friend, group, true);
  assert.deepEqual([await hidden(friend), await hidden(creator)], [[true, true, true], [false, false, false]]);
  await setHidden(friend, group, false);
  assert.deepEqual(await hidden(friend), [false, false, false]);
  await setHidden(crypto.randomUUID(), group, true);
  assert.deepEqual(await hidden(creator), [false, false, false]);
});
