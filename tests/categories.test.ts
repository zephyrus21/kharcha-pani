import { after, test } from "node:test";
import assert from "node:assert/strict";
import { eq, inArray } from "drizzle-orm";
import { db } from "../db/index.ts";
import { categories, expenses, groups, users } from "../db/schema.ts";
import { budgetUse, CATEGORIES, findCategory, parseCategoryInput, toOwnCategories } from "../lib/categories.ts";
import { createGroupExpense } from "../lib/expenses.ts";
import { createGroup, joinGroup } from "../lib/groups.ts";
import { parseCategory } from "../lib/insights.ts";
import { choosable, getCategories, removeCategory, saveCategory } from "../lib/user-categories.ts";
import { testAccount } from "./fixtures.ts";

const ids: string[] = [];
const groupIds: string[] = [];

async function person(name: string) {
  const id = crypto.randomUUID();
  await db.insert(users).values({ id, ...testAccount(), name });
  ids.push(id);
  return id;
}

const pets = { label: "Pets", emoji: "🐶", budgetPaise: 150000 };
const active = async (userId: string) => (await getCategories(userId)).filter((c) => c.state === "active").map((c) => c.label);

after(async () => {
  try {
    if (groupIds.length > 0) await db.delete(groups).where(inArray(groups.id, groupIds));
    await db.delete(expenses).where(inArray(expenses.createdBy, ids));
    await db.delete(categories).where(inArray(categories.userId, ids));
    await db.delete(users).where(inArray(users.id, ids));
  } finally {
    await db.$client.end();
  }
});

const form = (emoji: string, name: string, budget = "") => {
  const data = new FormData();
  for (const [key, value] of Object.entries({ emoji, name, budget })) data.set(key, value);
  return data;
};

test("parseCategoryInput takes one emoji, a short name and an optional budget", () => {
  assert.deepEqual(parseCategoryInput(form("🏋️", "  Gym   fees ", "1,200")), { ok: true, value: { label: "Gym fees", emoji: "🏋️", budgetPaise: 120000 } });
  for (const emoji of ["👨‍👩‍👧", "🇮🇳", "✂️", "👶🏽"]) assert.equal(parseCategoryInput(form(emoji, "X")).ok, true, emoji);
  for (const emoji of ["", "a", "7", "🐶🐱", "🐶a", "<b>"]) assert.equal(parseCategoryInput(form(emoji, "X")).ok, false, emoji);
  for (const name of ["", "  ", "x".repeat(31)]) assert.equal(parseCategoryInput(form("🐶", name)).ok, false);
  for (const budget of ["0", "-5", "lots"]) assert.equal(parseCategoryInput(form("🐶", "X", budget)).ok, false);
});

test("budgetUse lists every active budget, fullest first, even with nothing spent", () => {
  const c = (id: string, budgetPaise: number | null, state: "active" | "removed" = "active") => ({ id, label: id, emoji: "🐶", budgetPaise, state });
  const list = [c("a", 1000), c("b", 1000), c("c", 500, "removed"), c("d", null), c("e", 1000)];
  const rows = [["a", 300], ["b", 1200], ["a", 100], ["c", 900], ["d", 900]].map(([category, sharePaise]) => ({ category: String(category), sharePaise: Number(sharePaise) }));
  assert.deepEqual(budgetUse(list, rows).map((b) => [b.id, b.paise]), [["b", 1200], ["a", 400], ["e", 0]]);
});

test("everyone starts with the built-in ones, and changes stay private", async () => {
  const [me, other] = [await person("Asha"), await person("Ravi")];
  assert.deepEqual(await active(me), CATEGORIES.map((c) => c.label));
  assert.deepEqual(await saveCategory(me, "food", { label: "Eating out", emoji: "🍜", budgetPaise: 600000 }), { ok: true });
  assert.deepEqual(await saveCategory(me, null, pets), { ok: true });
  const mine = await active(me);
  assert.equal(mine[0], "Eating out");
  assert.deepEqual(mine.slice(-2), ["Pets", "Other"]);
  assert.equal(findCategory(await getCategories(me), "food").budgetPaise, 600000);
  assert.deepEqual(await active(other), CATEGORIES.map((c) => c.label));
});

test("a name can be used once, and quick double taps add one", async () => {
  const me = await person("Asha");
  const results = await Promise.all([saveCategory(me, null, pets), saveCategory(me, null, pets)]);
  assert.equal(results.filter((r) => r.ok).length, 1);
  assert.equal((await saveCategory(me, null, { ...pets, label: "FOOD" })).ok, false);
  assert.equal((await saveCategory(me, "rent", { ...pets, label: "pets" })).ok, false);
  assert.equal((await saveCategory(me, "nope", pets)).ok, false);
});

test("a removed one can't be chosen, still names old expenses, and comes back when added again", async () => {
  const me = await person("Asha");
  await saveCategory(me, null, pets);
  const id = (await getCategories(me)).find((c) => c.label === "Pets")!.id;
  assert.equal(await removeCategory(me, id), true);
  assert.equal(await removeCategory(me, "food"), true);
  assert.equal(await removeCategory(me, id), false);
  assert.equal(await removeCategory(me, "other"), false);
  assert.equal((await choosable(me)).includes("food"), false);
  assert.equal((await choosable(me, "food")).includes("food"), true);
  const list = await getCategories(me);
  assert.deepEqual([findCategory(list, id).label, findCategory(list, "food").label], ["Pets", "Food"]);
  assert.equal(parseCategory("food", list), "food");
  assert.equal((await saveCategory(me, "food", pets)).ok, false);
  assert.deepEqual(await saveCategory(me, null, { label: "pets", emoji: "🐱", budgetPaise: null }), { ok: true });
  const back = (await getCategories(me)).filter((c) => /pets/i.test(c.label));
  assert.deepEqual(back, [{ id, label: "pets", emoji: "🐱", budgetPaise: null, state: "active" }]);
});

test("a group sees the name of someone's category, but never their budget, renames or other categories", async () => {
  const [me, ravi, stranger] = [await person("Asha"), await person("Ravi"), await person("Zed")];
  const goa = await createGroup(ravi, "Goa");
  groupIds.push(goa);
  const [row] = await db.select().from(groups).where(eq(groups.id, goa));
  await joinGroup(me, row.inviteToken!);
  await saveCategory(ravi, null, pets);
  await saveCategory(ravi, null, { label: "Secret", emoji: "🎁", budgetPaise: 100 });
  await saveCategory(ravi, "food", { label: "Snacks", emoji: "🍿", budgetPaise: 100 });
  const theirs = (await getCategories(ravi)).find((c) => c.label === "Pets")!.id;
  await createGroupExpense(ravi, goa, {
    amountPaise: 1000, category: theirs, description: "Dog food", spentOn: "2026-12-20", paidBy: ravi, splitType: "exact",
    splits: [{ userId: me, sharePaise: 1000, percentBp: null }],
  });

  const list = await getCategories(me);
  assert.deepEqual(list.filter((c) => c.state === "theirs"), [{ id: theirs, label: "Pets", emoji: "🐶", budgetPaise: null, state: "theirs" }]);
  assert.equal(findCategory(list, "food").label, "Food");
  assert.equal((await choosable(me)).includes(theirs), false);
  assert.equal(parseCategory(theirs, list), "");
  assert.equal((await saveCategory(me, theirs, pets)).ok, false);
  assert.equal(await removeCategory(me, theirs), false);
  assert.equal((await getCategories(stranger)).length, CATEGORIES.length);

  assert.deepEqual(toOwnCategories(list, [{ category: theirs }, { category: "food" }]), [
    { category: "other", original: theirs },
    { category: "food", original: "food" },
  ]);
  await saveCategory(me, null, { ...pets, label: "PETS" });
  const mine = await getCategories(me);
  assert.equal(toOwnCategories(mine, [{ category: theirs }])[0].category, mine.find((c) => c.label === "PETS")!.id);
});
