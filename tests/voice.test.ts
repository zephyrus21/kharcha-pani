import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { eq, inArray } from "drizzle-orm";
import { db } from "../db/index.ts";
import { expenseSplits, expenses, groupMembers, groups, users, voiceUse } from "../db/schema.ts";
import { createGroup } from "../lib/groups.ts";
import { placeDraft, readDraft, takeClip, voiceContext, type Draft } from "../lib/voice.ts";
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
  const [row] = await db.select().from(expenses).where(eq(expenses.id, outcome.id));
  const splits = await db.select().from(expenseSplits).where(eq(expenseSplits.expenseId, outcome.id));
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
  assert.deepEqual(readDraft(null), { amount: "", note: "", category: "", date: "", group: "", groupId: "", paidBy: "me", split: "equal", shares: [] });
  assert.deepEqual(readDraft({ amount: 5, shares: [null, 3, { person: "Ravi" }] }).shares, [{ person: "Ravi", value: "" }]);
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
  assert.deepEqual(asked.choices.map((c) => c.name).sort(), ["Flat", "Goa Trip"]);
  const answered = await saved({ ...asked.draft, groupId: goa });
  assert.equal(answered.row.groupId, goa);
  assert.deepEqual(answered.shares, { [me]: 90000, [ravi]: 90000 });
});

test("a missing amount is asked for, never guessed", async () => {
  for (const amount of ["", "0", "lots", "-5"]) {
    const asked = await say({ amount, date: "2026-12-21" });
    assert.ok(asked.kind === "ask" && asked.choices.length === 0 && asked.question === "How much was it?", amount);
    assert.equal(asked.draft.date, "2026-12-21");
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
  assert.deepEqual(spellings({ ...context, categories: [], groups: [{ id: "x", name: "a<b", members: [{ id: "y", label: "one two three four five six" }] }] }), []);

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
  assert.deepEqual(drafts.map((d) => [d.amount, d.group, d.groupId]), [["1800", "Flat", ""]]);
  const message = JSON.parse(JSON.parse(String(sent[1].body)).messages[0].content);
  assert.equal(message.today, "2026-12-22, Tuesday");
  assert.deepEqual(message.groups.find((g: { name: string }) => g.name === "Goa Trip").members.sort(), ["Ravi", "me"]);
  assert.ok(!String(sent[1].body).includes(me) && !String(sent[1].body).includes(ravi), "no account IDs are sent");

  reply = answer("refusal");
  await assert.rejects(understand("x", me, context));
  status = 401;
  await assert.rejects(hear(new File(["x"], "blob", { type: "audio/webm" }), context), /401/);
});
