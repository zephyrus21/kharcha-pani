import { after, test } from "node:test";
import assert from "node:assert/strict";
import { eq, inArray } from "drizzle-orm";
import { db } from "../db/index.ts";
import { groups, users } from "../db/schema.ts";
import { addComment, deleteComment, listComments } from "../lib/comments.ts";
import { createGroupExpense, deleteGroupExpense, updateGroupExpense } from "../lib/expenses.ts";
import { addGuest, createGroup, getGroup, getGroupLedger, joinGroup, listGroupOptions, setClosed, setKind } from "../lib/groups.ts";
import { describeChange, getChanges } from "../lib/history.ts";
import { createDue, createRecurring } from "../lib/recurring.ts";
import { createSettlement } from "../lib/settlements.ts";
import { placeDraft, readDraft, voiceContext } from "../lib/voice.ts";
import { testAccount } from "./fixtures.ts";

process.env.RECURRING_ENABLED = "true";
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

async function setup() {
  const [asha, ravi, stranger] = [await account("Asha"), await account("Ravi"), await account("Stranger")];
  const group = await createGroup(asha, "Goa", "trip");
  groupIds.push(group);
  const token = (await db.select().from(groups).where(eq(groups.id, group)))[0].inviteToken!;
  await joinGroup(ravi, token);
  return { asha, ravi, stranger, group, token };
}

const dinner = (paidBy: string, people: string[], each = 1000, description = "Dinner") => ({
  amountPaise: each * people.length,
  category: "food",
  description,
  spentOn: "2026-12-10",
  paidBy,
  splitType: "equal" as const,
  splits: people.map((userId) => ({ userId, sharePaise: each, percentBp: null })),
});

test("only the creator sets the type, and only a trip can be closed", async () => {
  const { asha, ravi, group } = await setup();
  assert.equal(await setKind(ravi, group, "home"), false);
  assert.equal(await setKind(asha, group, "castle"), false);
  assert.equal(await setClosed(ravi, group, true), false);
  assert.equal(await setClosed(asha, group, true), true);
  assert.equal(await setKind(asha, group, "home"), false, "a closed trip stays a trip");
  assert.equal(await setClosed(asha, group, false), true);
  assert.equal(await setKind(asha, group, "home"), true);
  assert.equal(await setClosed(asha, group, true), false);
  assert.deepEqual([(await getGroup(ravi, group))!.kind, (await getGroup(ravi, group))!.closed], ["home", false]);
});

test("a closed trip takes payments, but no new, changed or deleted expenses", async () => {
  const { asha, ravi, group } = await setup();
  const id = (await createGroupExpense(asha, group, dinner(asha, [asha, ravi])))!;
  const schedule = { date: "2029-01-01", frequency: "monthly" as const, endDate: null };
  const rule = await createRecurring(asha, group, dinner(asha, [asha, ravi]), schedule, "2028-12-01");
  assert.ok(rule.ok);
  await setClosed(asha, group, true);

  assert.equal(await createGroupExpense(asha, group, dinner(asha, [asha, ravi])), null);
  assert.equal(await updateGroupExpense(asha, id, dinner(asha, [asha, ravi], 2000)), false);
  assert.equal(await deleteGroupExpense(asha, id), false);
  assert.equal((await createRecurring(asha, group, dinner(asha, [asha, ravi]), schedule, "2028-12-01")).ok, false);
  assert.equal(await db.transaction((tx) => createDue(tx, rule.id, "2029-02-01")), 0);
  assert.equal((await listGroupOptions(asha)).find((g) => g.id === group)!.closed, true);

  const say = async (draft: object) => placeDraft(asha, readDraft(draft), await voiceContext(asha));
  const spoken = await say({ kind: "expense", amount: "50", note: "Chai", category: "food", group: "Goa" });
  assert.ok(spoken.kind === "failed" && /closed/.test(spoken.message), JSON.stringify(spoken));
  const paid = await say({ kind: "payment", from: "Ravi", to: "me", amount: "5", group: "Goa" });
  assert.equal(paid.kind, "saved");

  assert.ok(await createSettlement(ravi, group, { fromUser: ravi, toUser: asha, amountPaise: 500, settledOn: "2026-12-11" }));
  assert.equal((await getGroupLedger(asha, group))!.debts.length, 0);
  await setClosed(asha, group, false);
  assert.ok(await createGroupExpense(ravi, group, dinner(asha, [asha, ravi])));
});

test("an edit and a delete are recorded with what it was before, for members only", async () => {
  const { asha, ravi, stranger, group } = await setup();
  const id = (await createGroupExpense(asha, group, dinner(asha, [asha, ravi])))!;
  await updateGroupExpense(ravi, id, dinner(asha, [asha, ravi]));
  assert.deepEqual(await getChanges(asha, group), [], "saving without a change records nothing");

  await updateGroupExpense(ravi, id, dinner(ravi, [asha, ravi], 2000, "Big dinner"));
  assert.equal(await updateGroupExpense(stranger, id, dinner(asha, [asha, ravi])), false);
  assert.equal((await getGroupLedger(asha, group))!.items[0].edited, true);
  await deleteGroupExpense(asha, id);

  const [gone, edit, ...rest] = await getChanges(ravi, group);
  assert.equal(rest.length, 0);
  assert.deepEqual([gone.byId, gone.after, gone.before.amountPaise, gone.exists], [asha, null, 4000, false]);
  assert.deepEqual([edit.byId, edit.before.amountPaise, edit.after!.amountPaise], [ravi, 2000, 4000]);
  assert.equal(edit.names[asha], "Asha");
  assert.equal((await getChanges(asha, group, id)).length, 2);
  assert.deepEqual(await getChanges(stranger, group), []);
  assert.deepEqual(await getChanges(asha, "nope"), []);
});

test("history follows a guest to their account", async () => {
  const { asha, group, token } = await setup();
  await addGuest(asha, group, "Zoya");
  const guest = (await getGroup(asha, group))!.members.find((m) => m.guest)!.id;
  const id = (await createGroupExpense(asha, group, dinner(guest, [asha, guest])))!;
  await updateGroupExpense(asha, id, dinner(asha, [asha, guest]));
  const real = await account("Zoya K");
  assert.equal(await joinGroup(real, token, guest), group);
  const [change] = await getChanges(asha, group);
  assert.equal(change.before.paidBy, real);
  assert.deepEqual(Object.keys(change.after!.shares).sort(), [asha, real].sort());
  assert.equal(change.names[real], "Zoya K");
});

test("describeChange says only what is different", () => {
  const before = { description: "Dinner", amountPaise: 2000, category: "food", spentOn: "2026-12-10", paidBy: "a", splitType: "equal", shares: { a: 1000, b: 1000 } };
  const names = { a: "Asha", b: "Ravi" } as Record<string, string>;
  const say = (after: Partial<typeof before>) => describeChange(before, { ...before, ...after }, (id) => names[id], (id) => id);
  assert.deepEqual(say({ amountPaise: 4000, shares: { a: 2000, b: 2000 } }), ["Amount: ₹20 to ₹40"]);
  assert.deepEqual(say({ description: "Lunch", category: "fun", spentOn: "2026-12-11", paidBy: "b" }), [
    "Note: “Dinner” to “Lunch”",
    "Category: food to fun",
    "Date: 10 Dec 2026 to 11 Dec 2026",
    "Paid by: Asha to Ravi",
  ]);
  assert.deepEqual(say({ shares: { a: 2000 } as never }), ["Split: Asha ₹10, Ravi ₹10 to Asha ₹20"]);
  assert.deepEqual(say({ splitType: "exact", shares: { a: 500, b: 1500 } }), ["Split: Asha ₹10, Ravi ₹10 to Asha ₹5, Ravi ₹15"]);
});

test("members can comment, and delete only their own", async () => {
  const { asha, ravi, stranger, group } = await setup();
  const id = (await createGroupExpense(asha, group, dinner(asha, [asha, ravi])))!;
  assert.equal(await addComment(ravi, id, "  This included the cab "), null);
  assert.equal(await addComment(asha, id, "Thanks"), null);
  assert.ok(await addComment(stranger, id, "Hi"));
  assert.ok(await addComment(asha, id, "   "));
  assert.ok(await addComment(asha, id, "x".repeat(501)));
  assert.ok(await addComment(asha, "nope", "Hi"));

  const comments = await listComments(asha, id);
  assert.deepEqual(comments.map((c) => [c.name, c.text, c.mine]), [["Ravi", "This included the cab", false], ["Asha", "Thanks", true]]);
  assert.deepEqual(await listComments(stranger, id), []);
  assert.equal((await getGroupLedger(asha, group))!.items[0].comments, 2);

  await deleteComment(asha, comments[0].id);
  assert.equal((await listComments(asha, id)).length, 2);
  await deleteComment(ravi, comments[0].id);
  assert.equal((await listComments(asha, id)).length, 1);
  assert.equal(await deleteGroupExpense(asha, id), true);
  assert.deepEqual(await listComments(asha, id), []);
});
