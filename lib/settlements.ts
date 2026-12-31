import { and, eq, inArray } from "drizzle-orm";
import { db } from "../db/index.ts";
import { groupMembers, settlements } from "../db/schema.ts";
import { allMembers } from "./expenses.ts";
import type { SettlementInput } from "./settlement-input.ts";
import { isUuid } from "./uuid.ts";

// Caller, sender and receiver must all be members, checked in the same transaction as the insert.
export async function createSettlement(
  userId: string,
  groupId: string,
  input: SettlementInput,
): Promise<string | null> {
  if (!isUuid(groupId)) return null;
  if (input.fromUser === input.toUser) return null;
  return db.transaction(async (tx) => {
    if (!(await allMembers(tx, groupId, [userId, input.fromUser, input.toUser]))) return null;
    const [row] = await tx
      .insert(settlements)
      .values({
        groupId,
        fromUser: input.fromUser,
        toUser: input.toUser,
        createdBy: userId,
        amountPaise: input.amountPaise,
        settledOn: input.settledOn,
      })
      .returning({ id: settlements.id });
    return row.id;
  });
}

// Returns the group ID when a payment was deleted. Any member may delete; the WHERE clause is the check.
export async function deleteSettlement(userId: string, id: string): Promise<string | null> {
  if (!isUuid(id)) return null;
  const myGroups = db
    .select({ groupId: groupMembers.groupId })
    .from(groupMembers)
    .where(eq(groupMembers.userId, userId));
  const [deleted] = await db
    .delete(settlements)
    .where(and(eq(settlements.id, id), inArray(settlements.groupId, myGroups)))
    .returning({ groupId: settlements.groupId });
  return deleted?.groupId ?? null;
}
