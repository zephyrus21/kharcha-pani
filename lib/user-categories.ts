import { asc, eq, sql } from "drizzle-orm";
import { db } from "../db/index.ts";
import { categories, users } from "../db/schema.ts";
import { CATEGORIES, sameName, type Category, type CategoryInput } from "./categories.ts";

const MAX_CATEGORIES = 50;
const isBuiltIn = (id: string) => CATEGORIES.some((c) => c.id === id);

type Querier = Pick<typeof db, "select">;

// Built-in ones first, then my own, with Other last. After those, other people's that my groups' expenses use.
export async function getCategories(userId: string, q: Querier = db): Promise<Category[]> {
  // Someone else's change to a built-in category is private to them, so only their UUIDs are read.
  const rows = await q
    .select()
    .from(categories)
    .where(
      sql`${categories.userId} = ${userId} or (length(${categories.id}) = 36 and ${categories.id} in (
        select e.category from expense e join group_member m on m.group_id = e.group_id where m.user_id = ${userId}
        union select e.category from expense_split s join expense e on e.id = s.expense_id where s.user_id = ${userId}
        union select r.category from recurring_expense r join group_member m on m.group_id = r.group_id where m.user_id = ${userId}))`,
    )
    .orderBy(asc(categories.createdAt));

  const toCategory = (row: (typeof rows)[number]): Category => ({
    id: row.id,
    label: row.name,
    emoji: row.emoji,
    budgetPaise: row.userId === userId ? row.budgetPaise : null,
    state: row.userId !== userId ? "theirs" : row.removed ? "removed" : "active",
  });
  const mine = rows.filter((row) => row.userId === userId);
  const builtIn = CATEGORIES.map(({ id, label, emoji }): Category => {
    const row = mine.find((r) => r.id === id);
    return row ? toCategory(row) : { id, label, emoji, budgetPaise: null, state: "active" };
  });
  return [
    ...builtIn.slice(0, -1),
    ...mine.filter((row) => !isBuiltIn(row.id)).map(toCategory),
    ...builtIn.slice(-1),
    ...rows.filter((row) => row.userId !== userId).map(toCategory),
  ];
}

// What a form may submit: my active categories, and the one the expense already has.
export async function choosable(userId: string, current?: string): Promise<string[]> {
  const ids = (await getCategories(userId)).filter((c) => c.state === "active").map((c) => c.id);
  return current === undefined ? ids : [...ids, current];
}

// Changes one category, or adds one when `id` is null. Adding the name of a removed one brings that one back.
// The lock makes two quick taps wait for each other, so they can't both add the same name.
export async function saveCategory(
  userId: string,
  id: string | null,
  input: CategoryInput,
): Promise<{ ok: true } | { ok: false; error: string }> {
  return db.transaction(async (tx) => {
    await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("update");
    const mine = (await getCategories(userId, tx)).filter((c) => c.state !== "theirs");
    if (id !== null && !mine.some((c) => c.id === id && c.state === "active"))
      return { ok: false, error: "Category not found." };
    if (mine.some((c) => c.state === "active" && c.id !== id && sameName(c.label, input.label)))
      return { ok: false, error: `You already have a category called ${input.label}.` };
    const removed = mine.find((c) => c.state === "removed" && sameName(c.label, input.label));
    if (id === null && !removed && mine.filter((c) => c.state === "active").length >= MAX_CATEGORIES)
      return { ok: false, error: `You can have up to ${MAX_CATEGORIES} categories.` };

    const values = { name: input.label, emoji: input.emoji, budgetPaise: input.budgetPaise, removed: false };
    await tx
      .insert(categories)
      .values({ userId, id: id ?? removed?.id ?? crypto.randomUUID(), ...values })
      .onConflictDoUpdate({ target: [categories.userId, categories.id], set: values });
    return { ok: true };
  });
}

// Old expenses keep it. Returns false for Other and for anything that isn't an active category of mine.
export async function removeCategory(userId: string, id: string): Promise<boolean> {
  const found = (await getCategories(userId)).find((c) => c.id === id && c.state === "active");
  if (!found || id === "other") return false;
  await db
    .insert(categories)
    .values({ userId, id, name: found.label, emoji: found.emoji, removed: true })
    .onConflictDoUpdate({ target: [categories.userId, categories.id], set: { removed: true } });
  return true;
}
