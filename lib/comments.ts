import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "../db/index.ts";
import { expenseComments, expenses, groupMembers, users } from "../db/schema.ts";
import { isUuid } from "./uuid.ts";

export const MAX_COMMENT = 500;

const inGroupOf = (userId: string) =>
  and(eq(groupMembers.groupId, expenses.groupId), eq(groupMembers.userId, userId));

// Oldest first. Empty for people outside the group.
export async function listComments(userId: string, expenseId: string) {
  if (!isUuid(expenseId)) return [];
  return db
    .select({
      id: expenseComments.id,
      text: expenseComments.text,
      createdAt: expenseComments.createdAt,
      name: users.name,
      mine: sql<boolean>`${expenseComments.userId} = ${userId}`,
    })
    .from(expenseComments)
    .innerJoin(expenses, eq(expenses.id, expenseComments.expenseId))
    .innerJoin(groupMembers, inGroupOf(userId))
    .innerJoin(users, eq(users.id, expenseComments.userId))
    .where(eq(expenseComments.expenseId, expenseId))
    .orderBy(asc(expenseComments.createdAt));
}

// For any member, on a group expense. Returns what went wrong, or null.
export async function addComment(userId: string, expenseId: string, value: unknown): Promise<string | null> {
  const text = typeof value === "string" ? value.trim() : "";
  if (text === "" || [...text].length > MAX_COMMENT) return `A comment must be 1 to ${MAX_COMMENT} characters.`;
  const gone = "This expense isn't there any more.";
  if (!isUuid(expenseId)) return gone;
  return db.transaction(async (tx) => {
    // The lock makes deleting the expense wait for this.
    const [found] = await tx
      .select({ id: expenses.id })
      .from(expenses)
      .innerJoin(groupMembers, inGroupOf(userId))
      .where(eq(expenses.id, expenseId))
      .for("key share", { of: expenses });
    if (!found) return gone;
    await tx.insert(expenseComments).values({ expenseId, userId, text });
    return null;
  });
}

// Only my own, in a group I am still in.
export async function deleteComment(userId: string, id: string): Promise<void> {
  if (!isUuid(id)) return;
  await db.delete(expenseComments).where(
    and(
      eq(expenseComments.id, id),
      eq(expenseComments.userId, userId),
      sql`exists (select 1 from expense e join group_member m on m.group_id = e.group_id
        where e.id = ${expenseComments.expenseId} and m.user_id = ${userId})`,
    ),
  );
}
