import { and, asc, desc, eq, isNotNull, sql } from "drizzle-orm";
import { db } from "../db/index.ts";
import { expenseSplits, expenses, groupMembers, groups, settlements, users } from "../db/schema.ts";
import { netBalances, simplifyDebts } from "./balances.ts";
import { isUuid } from "./uuid.ts";
import { isInviteToken, newInviteToken } from "./invite.ts";

export function memberLabel(count: number): string {
  return count === 1 ? "1 member" : `${count} members`;
}

const memberCount = sql<number>`(select count(*)::int from ${groupMembers} where ${groupMembers.groupId} = ${groups.id})`;

export async function createGroup(userId: string, name: string): Promise<string> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(groups)
      .values({ name, createdBy: userId, inviteToken: newInviteToken() })
      .returning({ id: groups.id });
    await tx.insert(groupMembers).values({ groupId: row.id, userId });
    return row.id;
  });
}

// My net per group: what I paid and sent, minus my shares and what I received. Each side is grouped once, then joined.
export async function listGroups(userId: string) {
  const paid = db
    .select({
      groupId: expenses.groupId,
      paidPaise: sql<number>`sum(${expenses.amountPaise})::bigint`.mapWith(Number).as("paid_paise"),
    })
    .from(expenses)
    .where(and(eq(expenses.paidBy, userId), isNotNull(expenses.groupId)))
    .groupBy(expenses.groupId)
    .as("paid");
  const owed = db
    .select({
      groupId: expenses.groupId,
      owedPaise: sql<number>`sum(${expenseSplits.sharePaise})::bigint`.mapWith(Number).as("owed_paise"),
    })
    .from(expenseSplits)
    .innerJoin(expenses, eq(expenses.id, expenseSplits.expenseId))
    .where(eq(expenseSplits.userId, userId))
    .groupBy(expenses.groupId)
    .as("owed");
  const sent = db
    .select({
      groupId: settlements.groupId,
      sentPaise: sql<number>`sum(${settlements.amountPaise})::bigint`.mapWith(Number).as("sent_paise"),
    })
    .from(settlements)
    .where(eq(settlements.fromUser, userId))
    .groupBy(settlements.groupId)
    .as("sent");
  const received = db
    .select({
      groupId: settlements.groupId,
      receivedPaise: sql<number>`sum(${settlements.amountPaise})::bigint`.mapWith(Number).as("received_paise"),
    })
    .from(settlements)
    .where(eq(settlements.toUser, userId))
    .groupBy(settlements.groupId)
    .as("received");

  return db
    .select({
      id: groups.id,
      name: groups.name,
      memberCount,
      netPaise: sql<number>`(coalesce(${paid.paidPaise}, 0) + coalesce(${sent.sentPaise}, 0) - coalesce(${owed.owedPaise}, 0) - coalesce(${received.receivedPaise}, 0))`.mapWith(Number),
    })
    .from(groups)
    .innerJoin(groupMembers, eq(groupMembers.groupId, groups.id))
    .leftJoin(paid, eq(paid.groupId, groups.id))
    .leftJoin(owed, eq(owed.groupId, groups.id))
    .leftJoin(sent, eq(sent.groupId, groups.id))
    .leftJoin(received, eq(received.groupId, groups.id))
    .where(eq(groupMembers.userId, userId))
    .orderBy(desc(groups.createdAt));
}

// Null for non-members. Nets and items are summed in SQL; debts are simplified in lib/balances.ts.
// A payment counts as the sender having paid and the receiver having owed, so nets need no special case.
export async function getGroupLedger(userId: string, groupId: string) {
  if (!isUuid(groupId)) return null;
  const [member] = await db
    .select({ userId: groupMembers.userId })
    .from(groupMembers)
    .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, userId)))
    .limit(1);
  if (!member) return null;

  // One snapshot for all three reads: a save landing between them would leave balances that do not sum to zero.
  return db.transaction(
    async (tx) => {
      const paid = await tx
        .select({
          userId: expenses.paidBy,
          paise: sql<number>`sum(${expenses.amountPaise})::bigint`.mapWith(Number),
        })
        .from(expenses)
        .where(eq(expenses.groupId, groupId))
        .groupBy(expenses.paidBy);
      const owed = await tx
        .select({
          userId: expenseSplits.userId,
          paise: sql<number>`sum(${expenseSplits.sharePaise})::bigint`.mapWith(Number),
        })
        .from(expenseSplits)
        .innerJoin(expenses, eq(expenses.id, expenseSplits.expenseId))
        .where(eq(expenses.groupId, groupId))
        .groupBy(expenseSplits.userId);

      const sentOut = await tx
        .select({
          userId: settlements.fromUser,
          paise: sql<number>`sum(${settlements.amountPaise})::bigint`.mapWith(Number),
        })
        .from(settlements)
        .where(eq(settlements.groupId, groupId))
        .groupBy(settlements.fromUser);
      const receivedIn = await tx
        .select({
          userId: settlements.toUser,
          paise: sql<number>`sum(${settlements.amountPaise})::bigint`.mapWith(Number),
        })
        .from(settlements)
        .where(eq(settlements.groupId, groupId))
        .groupBy(settlements.toUser);
      const payments = await tx
        .select({
          id: settlements.id,
          fromUser: settlements.fromUser,
          toUser: settlements.toUser,
          amountPaise: settlements.amountPaise,
          settledOn: settlements.settledOn,
          createdAt: settlements.createdAt,
        })
        .from(settlements)
        .where(eq(settlements.groupId, groupId))
        .orderBy(desc(settlements.settledOn), desc(settlements.createdAt));

      const net = netBalances([...paid, ...sentOut], [...owed, ...receivedIn]);
      const items = await tx
        .select({
          id: expenses.id,
          description: expenses.description,
          category: expenses.category,
          spentOn: expenses.spentOn,
          amountPaise: expenses.amountPaise,
          paidBy: expenses.paidBy,
          createdAt: expenses.createdAt,
          mySharePaise: sql<number>`coalesce(${expenseSplits.sharePaise}, 0)`.mapWith(Number),
        })
        .from(expenses)
        .leftJoin(
          expenseSplits,
          and(eq(expenseSplits.expenseId, expenses.id), eq(expenseSplits.userId, userId)),
        )
        .where(eq(expenses.groupId, groupId))
        .orderBy(desc(expenses.spentOn), desc(expenses.createdAt));

      return { net, debts: simplifyDebts(net), items, settlements: payments };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

export async function getGroup(userId: string, id: string) {
  if (!isUuid(id)) return null;
  const [group] = await db
    .select({
      id: groups.id,
      name: groups.name,
      createdBy: groups.createdBy,
      inviteToken: groups.inviteToken,
    })
    .from(groups)
    .innerJoin(groupMembers, and(eq(groupMembers.groupId, groups.id), eq(groupMembers.userId, userId)))
    .where(eq(groups.id, id))
    .limit(1);
  if (!group) return null;

  const members = await db
    .select({ id: users.id, name: users.name, image: users.image, upiId: users.upiId })
    .from(groupMembers)
    .innerJoin(users, eq(users.id, groupMembers.userId))
    .where(eq(groupMembers.groupId, id))
    .orderBy(asc(groupMembers.joinedAt), asc(groupMembers.userId));

  return { ...group, members };
}

// Only the creator may change the link. The WHERE clause is the check, so a direct call is covered too.
export async function setInvite(
  userId: string,
  groupId: string,
  action: "regenerate" | "revoke",
): Promise<boolean> {
  if (!isUuid(groupId)) return false;
  if (action !== "regenerate" && action !== "revoke") return false;
  const token = action === "regenerate" ? newInviteToken() : null;
  const updated = await db
    .update(groups)
    .set({ inviteToken: token })
    .where(and(eq(groups.id, groupId), eq(groups.createdBy, userId)))
    .returning({ id: groups.id });
  return updated.length > 0;
}

export async function getInvite(token: string) {
  if (!isInviteToken(token)) return null;
  const [row] = await db
    .select({ groupId: groups.id, name: groups.name, memberCount })
    .from(groups)
    .where(eq(groups.inviteToken, token))
    .limit(1);
  return row ? { groupId: row.groupId, name: row.name, memberCount: row.memberCount } : null;
}

export async function joinGroup(userId: string, token: string): Promise<string | null> {
  if (!isInviteToken(token)) return null;
  return db.transaction(async (tx) => {
    // FOR SHARE makes a concurrent revoke wait, so a join cannot land on a link that was just turned off.
    const [group] = await tx
      .select({ id: groups.id })
      .from(groups)
      .where(eq(groups.inviteToken, token))
      .for("share")
      .limit(1);
    if (!group) return null;
    await tx
      .insert(groupMembers)
      .values({ groupId: group.id, userId })
      .onConflictDoNothing();
    return group.id;
  });
}

// Every group I am in, with its members, for the expense form's "Add to" and "Paid by" fields.
export async function listGroupOptions(userId: string) {
  const rows = await listGroups(userId);
  return Promise.all(
    rows.map(async (row) => {
      const group = await getGroup(userId, row.id);
      return {
        id: row.id,
        name: row.name,
        members: (group?.members ?? []).map((m) => ({ id: m.id, label: m.name })),
      };
    }),
  );
}
