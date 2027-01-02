import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { eq, inArray } from "drizzle-orm";
import { db } from "../db/index.ts";
import { expenseSplits, expenses, groupMembers, groups, settlements, users, voiceUse } from "../db/schema.ts";
import { createGroup } from "../lib/groups.ts";
import { placeDraft, readDraft, takeClip, undoOne, voiceContext, type ExpenseDraft as Draft } from "../lib/voice.ts";
import { hear, spellings, understand } from "../lib/voice-ai.ts";
import { testAccount } from "./fixtures.ts";

const ids: string[] = [];
const made: string[] = [];
let me: string, ravi: string, zoya: string, flat: string, goa: string;

async function person(name: string) {
  const id = crypto.randomUUID();
  await db.insert(users).values({ id, ...testAccount(), name });
  ids.push(id);
  return id;
}

before(async () => {
  [me, ravi, zoya] = [await person("Asha"), await person("Ravi"), await person("Zoya")];
  [flat, goa] = [await createGroup(me, "Flat"), await createGroup(me, "Goa Trip")];
  made.push(flat, goa);
  await db.insert(groupMembers).values([
    { groupId: flat, userId: ravi },
    { groupId: flat, userId: zoya },
    { groupId: goa, userId: ravi },
  ]);
});

after(async () => {
  try {
    await db.delete(expenses).where(inArray(expenses.createdBy, ids));
    await db.delete(settlements).where(inArray(settlements.groupId, made));
    await db.delete(groupMembers).where(inArray(groupMembers.groupId, made));
    await db.delete(groups).where(inArray(groups.id, made));
    await db.delete(voiceUse).where(inArray(voiceUse.userId, ids));
    await db.delete(users).where(inArray(users.id, ids));
  } finally {
    await db.$client.end();
  }
});

const TODAY = "2026-12-22";
const say = async (draft: Partial<Draft>, who = me) =>
  placeDraft(who, readDraft({ amount: "1800", note: "Dinner", category: "food", date: TODAY, ...draft }), { ...(await voiceContext(who)), today: TODAY });
async function saved(draft: Partial<Draft>) {
  const outcome = await say(draft);
  assert.ok(outcome.kind === "saved", JSON.stringify(outcome));
  const [row] = await db.select().from(expenses).where(eq(expenses.id, outcome.undo.id));
  const splits = await db.select().from(expenseSplits).where(eq(expenseSplits.expenseId, outcome.undo.id));
  return { outcome, row, shares: Object.fromEntries(splits.map((s) => [s.userId, s.sharePaise])) };
}

test("with no group or person it is personal", async () => {
  const { row, outcome, shares } = await saved({ amount: "1,250.50", date: "2026-12-21" });
  assert.equal(row.groupId, null);
  assert.equal(row.amountPaise, 125050);
  assert.equal(row.spentOn, "2026-12-21");
  assert.equal(outcome.detail, "Food, yesterday");
  assert.deepEqual(shares, { [me]: 125050 });
});

test("odd answers fall back to something safe", async () => {
  const { row } = await saved({ category: "made-up", date: "2027-05-01", note: "" });
  assert.equal(row.category, "other");
  assert.equal(row.spentOn, TODAY, "a future date is today");
  assert.equal(row.description, "Other");
  assert.deepEqual(readDraft(null), { kind: "expense", amount: "", note: "", category: "", date: "", group: "", groupId: "", paidBy: "me", split: "equal", shares: [] });
  assert.deepEqual((readDraft({ amount: 5, shares: [null, 3, { person: "Ravi" }] }) as Draft).shares, [{ person: "Ravi", value: "" }]);
});

test("a named group is shared by everyone in it, and I paid", async () => {
  const { row, shares, outcome } = await saved({ group: "flat" });
  assert.equal(row.groupId, flat);
  assert.equal(row.paidBy, me);
  assert.deepEqual(shares, { [me]: 60000, [ravi]: 60000, [zoya]: 60000 });
  assert.equal(outcome.detail, "Flat, you paid, your share ₹600, today");
});

test("someone else can have paid, with amounts or percentages", async () => {
  const exact = await saved({ group: "Flat", paidBy: "ravi", split: "exact", shares: [{ person: "me", value: "300" }, { person: "Zoya", value: "1500" }] });
  assert.equal(exact.row.paidBy, ravi);
  assert.deepEqual(exact.shares, { [me]: 30000, [zoya]: 150000 });
  const percent = await saved({ group: "Flat", split: "percent", shares: [{ person: "me", value: "25" }, { person: "Ravi", value: "75" }] });
  assert.deepEqual(percent.shares, { [me]: 45000, [ravi]: 135000 });
});

test("splits that don't add up are not saved", async () => {
  const outcome = await say({ group: "Flat", split: "exact", shares: [{ person: "me", value: "300" }, { person: "Zoya", value: "1000" }] });
  assert.deepEqual(outcome, { kind: "failed", note: "Dinner", message: "Amounts add up to ₹1,300, not ₹1,800." });
});

test("a person finds the group, and two groups make it ask", async () => {
  const zoyaToo = [{ person: "me", value: "" }, { person: "Zoya", value: "" }];
  const { row, shares } = await saved({ shares: zoyaToo });
  assert.equal(row.groupId, flat);
  assert.deepEqual(shares, { [me]: 90000, [zoya]: 90000 });

  const asked = await say({ shares: [{ person: "me", value: "" }, { person: "Ravi", value: "" }] });
  assert.ok(asked.kind === "ask");
  assert.deepEqual(asked.choices.map((c) => c.label).sort(), ["Flat", "Goa Trip"]);
  const answered = await saved(asked.choices.find((c) => c.label === "Goa Trip")!.draft as Draft);
  assert.equal(answered.row.groupId, goa);
  assert.deepEqual(answered.shares, { [me]: 90000, [ravi]: 90000 });
});

test("a missing amount is asked for, never guessed", async () => {
  for (const amount of ["", "0", "lots", "-5"]) {
    const asked = await say({ amount, date: "2026-12-21" });
    assert.ok(asked.kind === "ask" && asked.choices.length === 0 && asked.question === "How much was it?", amount);
    assert.equal((asked.draft as Draft).date, "2026-12-21");
  }
});

test("unknown groups and people are not saved", async () => {
  const message = async (draft: Partial<Draft>, who?: string) => {
    const outcome = await say(draft, who);
    return outcome.kind === "failed" ? outcome.message : outcome.kind;
  };
  assert.equal(await message({ group: "Office" }), "You have no group called Office.");
  assert.equal(await message({ shares: [{ person: "me", value: "" }, { person: "Sameer", value: "" }] }), "You have no group with Sameer.");
  assert.equal(await message({ group: "Goa Trip", paidBy: "Zoya" }), "Zoya isn't in Goa Trip.");
  const other = await person("Stranger");
  assert.equal(await message({ groupId: flat }, other), "That group isn't in your list any more.");
});

test("two people with one name in a group are not guessed between", async () => {
  const twin = await person("Zoya");
  await db.insert(groupMembers).values({ groupId: flat, userId: twin });
  const outcome = await say({ group: "Flat", paidBy: "Zoya" });
  assert.ok(outcome.kind === "failed" && outcome.message.startsWith("More than one person in Flat is called Zoya."));
  await db.delete(groupMembers).where(eq(groupMembers.userId, twin));
});

test("50 clips a day, even when sent together, and a new day starts again", async () => {
  const taken = await Promise.all(Array.from({ length: 55 }, () => takeClip(zoya, TODAY)));
  assert.equal(taken.filter(Boolean).length, 50);
  assert.equal(await takeClip(zoya, "2026-12-23"), true);
});

test("the two services get what they need, and their answers are read", async (t) => {
  process.env.ELEVENLABS_API_KEY = process.env.ANTHROPIC_API_KEY = "test";
  const context = { ...(await voiceContext(me)), today: TODAY };
  assert.ok(["Flat", "Goa Trip", "Ravi", "Food"].every((name) => spellings(context).includes(name)));
  assert.deepEqual(spellings({ ...context, categories: [], groups: [{ id: "x", name: "a<b", closed: false, members: [{ id: "y", label: "one two three four five six" }] }] }), []);

  const sent: { url: string; body: unknown }[] = [];
  let reply: unknown;
  let status = 200;
  t.mock.method(globalThis, "fetch", async (url: string | URL | Request, init?: RequestInit) => {
    sent.push({ url: String(url), body: init?.body });
    return Response.json(reply, { status });
  });
  reply = { text: " Dinner 1800 in Flat " };
  assert.equal(await hear(new File(["x"], "blob", { type: "audio/mp4" }), context), "Dinner 1800 in Flat");
  const form = sent[0].body as FormData;
  assert.equal((form.get("file") as File).name, "voice.m4a");
  assert.ok(form.getAll("keyterms").includes("Goa Trip"));

  const answer = (stop_reason: string) => ({
    id: "m", type: "message", role: "assistant", model: "claude-haiku-5-5", stop_reason, usage: {},
    content: [
      { type: "thinking", thinking: "", signature: "s" },
      { type: "text", text: JSON.stringify({ expenses: [{ amount: "1800", note: "Dinner", category: "food", date: TODAY, group: "Flat", paidBy: "me", split: "equal", shares: [] }] }) },
    ],
  });
  reply = answer("end_turn");
  const drafts = await understand("Dinner 1800 in Flat", me, context);
  assert.deepEqual(drafts.map((d) => d.kind === "expense" && [d.amount, d.group, d.groupId]), [["1800", "Flat", ""]]);
  const message = JSON.parse(JSON.parse(String(sent[1].body)).messages[0].content);
  assert.equal(message.today, "2026-12-22, Tuesday");
  assert.deepEqual(message.groups.find((g: { name: string }) => g.name === "Goa Trip").members.sort(), ["Ravi", "me"]);
  assert.ok(!String(sent[1].body).includes(me) && !String(sent[1].body).includes(ravi), "no account IDs are sent");

  reply = answer("refusal");
  await assert.rejects(understand("x", me, context));
  status = 401;
  await assert.rejects(hear(new File(["x"], "blob", { type: "audio/webm" }), context), /401/);
});

// The rest uses its own people, so the numbers are easy to follow.
async function home() {
  const [a, r] = [await person("Asha"), await person("Ravi")];
  const [g, h] = [await createGroup(a, "Flat"), await createGroup(a, "Goa Trip")];
  made.push(g, h);
  await db.insert(groupMembers).values([{ groupId: g, userId: r }, { groupId: h, userId: r }]);
  const act = async (draft: object, who = a) => placeDraft(who, readDraft(draft), { ...(await voiceContext(who)), today: TODAY });
  const add = async (amount: string, note: string, more: object = {}) => {
    const outcome = await act({ kind: "expense", amount, note, category: "food", date: TODAY, ...more });
    assert.ok(outcome.kind === "saved", JSON.stringify(outcome));
    return outcome.undo.id;
  };
  const stored = async (id: string) => (await db.select().from(expenses).where(eq(expenses.id, id)))[0];
  return { a, r, g, h, act, add, stored };
}

test("a payment goes to the group where that money is owed, and can be undone", async () => {
  const { a, r, g, act, add } = await home();
  await add("1000", "Dinner", { group: "Flat" });
  const paid = await act({ kind: "payment", from: "Ravi", to: "me", amount: "200", date: TODAY });
  assert.ok(paid.kind === "saved", JSON.stringify(paid));
  assert.equal(paid.note, "Ravi paid you");
  const [row] = await db.select().from(settlements).where(eq(settlements.id, paid.undo.id));
  assert.deepEqual([row.groupId, row.fromUser, row.toUser, row.amountPaise], [g, r, a, 20000]);

  // I owe nothing anywhere, so paying Ravi could be for either group.
  const asked = await act({ kind: "payment", from: "me", to: "Ravi", amount: "200", date: TODAY });
  assert.ok(asked.kind === "ask" && asked.choices.length === 2);
  const noAmount = await act({ kind: "payment", from: "Ravi", to: "me", amount: "", date: TODAY });
  assert.ok(noAmount.kind === "ask" && noAmount.question === "How much was it?");
  for (const [from, to] of [["", "me"], ["Sameer", "me"], ["me", "me"]])
    assert.equal((await act({ kind: "payment", from, to, amount: "5", date: TODAY, group: "Flat" })).kind, "failed", from);

  const stranger = await person("Stranger");
  await undoOne(stranger, paid.undo);
  assert.equal((await db.select().from(settlements).where(eq(settlements.groupId, g))).length, 1, "only members can undo it");
  await undoOne(a, paid.undo);
  assert.equal((await db.select().from(settlements).where(eq(settlements.groupId, g))).length, 0);
});

test("a change finds the one expense, and undo puts it back", async () => {
  const { a, act, add, stored } = await home();
  const id = await add("250", "Chai", { date: "2026-12-21" });
  const today = await add("20", "Chai");
  const done = await act({ kind: "change", words: "chai", day: "2026-12-21", amount: "300" });
  assert.ok(done.kind === "saved", JSON.stringify(done));
  assert.equal(done.detail, "Food, yesterday. Was ₹250");
  assert.equal((await stored(id)).amountPaise, 30000);
  assert.equal((await stored(today)).amountPaise, 2000);
  await undoOne(a, done.undo);
  assert.equal((await stored(id)).amountPaise, 25000);

  const asked = await act({ kind: "change", words: "chai", category: "fun" });
  assert.ok(asked.kind === "ask");
  assert.deepEqual(asked.choices.map((c) => c.label), ["Chai, ₹20, today", "Chai, ₹250, yesterday"]);
  const picked = await act(asked.choices[1].draft);
  assert.ok(picked.kind === "saved");
  assert.deepEqual([(await stored(id)).category, (await stored(id)).amountPaise], ["fun", 25000]);

  const message = async (draft: object) => {
    const outcome = await act({ kind: "change", ...draft });
    return outcome.kind === "failed" ? outcome.message : outcome.kind;
  };
  assert.equal(await message({ words: "pizza", amount: "5" }), "I couldn't find an expense “pizza”.");
  assert.match(await message({ words: "chai" }), /^Say what it should be/);
  assert.match(await message({ amount: "300" }), /^Say which one/);
  assert.equal(await message({ id, amount: "250" }), "It already says that, so nothing changed.");
  assert.equal(await message({ id, amount: "lots" }), "Enter a valid amount, like 1250 or 99.50.");
  assert.equal(await message({ id, date: "2027-09-01" }), "It already says that, so nothing changed.");
});

test("a group expense keeps its way of splitting, and strangers can't change it", async () => {
  const { a, r, act, add, stored } = await home();
  const shares = async (id: string) =>
    Object.fromEntries((await db.select().from(expenseSplits).where(eq(expenseSplits.expenseId, id))).map((s) => [s.userId, s.sharePaise]));
  const id = await add("1000", "Dinner", { group: "Flat", split: "percent", shares: [{ person: "me", value: "25" }, { person: "Ravi", value: "75" }] });
  const done = await act({ kind: "change", words: "dinner", amount: "2000" });
  assert.ok(done.kind === "saved", JSON.stringify(done));
  assert.deepEqual(await shares(id), { [a]: 50000, [r]: 150000 });
  await undoOne(a, done.undo);
  assert.deepEqual(await shares(id), { [a]: 25000, [r]: 75000 });

  const exact = await add("900", "Movie", { group: "Flat", split: "exact", shares: [{ person: "me", value: "400" }, { person: "Ravi", value: "500" }] });
  const refused = await act({ kind: "change", words: "movie", amount: "1000" });
  assert.ok(refused.kind === "failed" && refused.message.startsWith("It is split by exact amounts"));
  assert.equal((await act({ kind: "change", words: "movie", note: "Film" })).kind, "saved");
  assert.deepEqual(await shares(exact), { [a]: 40000, [r]: 50000 });

  const stranger = await person("Stranger");
  assert.equal((await act({ kind: "change", id, amount: "5" }, stranger)).kind, "failed");
  await undoOne(stranger, { kind: "change", id, before: { amountPaise: 500, category: "food", description: "x", spentOn: TODAY } });
  await undoOne(stranger, { kind: "expense", id });
  assert.equal((await stored(id)).amountPaise, 100000);
});

test("questions are answered from my own shares", async () => {
  const { act, add } = await home();
  await add("1000", "Dinner", { group: "Flat" });
  await add("250", "Chai at work", { date: "2026-12-21" });
  await add("400", "Petrol", { category: "transport", date: "2026-11-30" });
  const ask = async (question: object) => {
    const outcome = await act(question);
    return outcome.kind === "answer" ? [outcome.title, ...outcome.lines] : [outcome.kind === "failed" ? outcome.message : outcome.kind];
  };
  const spending = (more: object) => ask({ kind: "spending", from: "2026-12-01", to: "2026-12-31", ...more });
  assert.deepEqual(await spending({ category: "food" }), ["₹750", "Food, 1 Dec to 31 Dec", "2 expenses, counting only your share"]);
  assert.deepEqual(await spending({ from: "2026-11-01" }), ["₹1,150", "1 Nov to 31 Dec", "3 expenses, counting only your share", "Most on Food ₹750, Transport ₹400"]);
  assert.deepEqual(await spending({ words: "chai" }), ["₹250", "“chai”, 1 Dec to 31 Dec", "1 expense"]);
  assert.deepEqual(await spending({ group: "personal" }), ["₹250", "personal only, 1 Dec to 31 Dec", "1 expense"]);
  assert.deepEqual(await spending({ group: "flat" }), ["₹500", "Flat, 1 Dec to 31 Dec", "1 expense, counting only your share"]);
  assert.deepEqual(await spending({ from: "junk", to: "", words: "pizza" }), ["₹0", "“pizza”, 1 Dec to 22 Dec", "Nothing found"]);
  assert.deepEqual(await spending({ category: "nonsense" }), ["I didn't get which category. Say its name as it is in the app."]);
  assert.deepEqual(await spending({ group: "Office" }), ["You have no group called Office."]);

  assert.deepEqual(await ask({ kind: "debts", person: "ravi" }), ["Ravi owes you ₹500", "In Flat"]);
  await add("600", "Cab", { group: "Goa Trip", paidBy: "Ravi" });
  assert.deepEqual(await ask({ kind: "debts" }), ["You owe ₹300, you are owed ₹500", "You owe Ravi ₹300 in Goa Trip", "Ravi owes you ₹500 in Flat"]);
  await act({ kind: "payment", from: "Ravi", to: "me", amount: "500", date: TODAY });
  assert.deepEqual(await ask({ kind: "debts", person: "Ravi", group: "Flat" }), ["All settled up", "You and Ravi in Flat"]);
  assert.deepEqual(await ask({ kind: "debts", person: "Sameer" }), ["You have no group with Sameer."]);
});
