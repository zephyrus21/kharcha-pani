import { eq } from "drizzle-orm";
import { db } from "../db/index.ts";
import { settlements } from "../db/schema.ts";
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

// Returns the group ID when a payment was deleted. Any member may delete, unless the sender or receiver has been
// removed from the group: that would bring back a debt nobody could settle.
export async function deleteSettlement(userId: string, id: string): Promise<string | null> {
  if (!isUuid(id)) return null;
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(settlements).where(eq(settlements.id, id)).limit(1);
    if (!row || !(await allMembers(tx, row.groupId, [userId, row.fromUser, row.toUser]))) return null;
    const deleted = await tx.delete(settlements).where(eq(settlements.id, id)).returning({ id: settlements.id });
    return deleted.length > 0 ? row.groupId : null;
  });
}
