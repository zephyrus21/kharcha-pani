import { and, asc, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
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

// Null for non-members. Debts are simplified in lib/balances.ts.
// A payment counts as the sender having paid and the receiver having owed, so nets need no special case.
// The reads run together, because each trip to the database is slow. They need no shared snapshot: an expense
// arrives in the same row as its splits, so each expense and each payment adds up to zero on its own.
export async function getGroupLedger(userId: string, groupId: string) {
  if (!isUuid(groupId)) return null;
  const [[member], rows, payments] = await Promise.all([
    db
      .select({ userId: groupMembers.userId })
      .from(groupMembers)
      .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, userId)))
      .limit(1),
    db
      .select({
        id: expenses.id,
        description: expenses.description,
        category: expenses.category,
        spentOn: expenses.spentOn,
        amountPaise: expenses.amountPaise,
        paidBy: expenses.paidBy,
        createdAt: expenses.createdAt,
        shares: sql<Record<string, number>>`(select coalesce(json_object_agg(s.user_id, s.share_paise), '{}') from expense_split s where s.expense_id = expense.id)`,
      })
      .from(expenses)
      .where(eq(expenses.groupId, groupId))
      .orderBy(desc(expenses.spentOn), desc(expenses.createdAt)),
    db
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
      .orderBy(desc(settlements.settledOn), desc(settlements.createdAt)),
  ]);
  if (!member) return null;

  const net = netBalances(
    [
      ...rows.map((e) => ({ userId: e.paidBy, paise: e.amountPaise })),
      ...payments.map((p) => ({ userId: p.fromUser, paise: p.amountPaise })),
    ],
    [
      ...rows.flatMap((e) => Object.entries(e.shares).map(([id, paise]) => ({ userId: id, paise }))),
      ...payments.map((p) => ({ userId: p.toUser, paise: p.amountPaise })),
    ],
  );
  const items = rows.map(({ shares, ...e }) => ({ ...e, mySharePaise: shares[userId] ?? 0 }));
  return { net, debts: simplifyDebts(net), items, settlements: payments };
}

function groupIdsOf(userId: string) {
  return db.select({ id: groupMembers.groupId }).from(groupMembers).where(eq(groupMembers.userId, userId));
}

// Null for non-members. One query: a row per member, each carrying the group.
export async function getGroup(userId: string, id: string) {
  if (!isUuid(id)) return null;
  const rows = await db
    .select({
      group: { id: groups.id, name: groups.name, createdBy: groups.createdBy, inviteToken: groups.inviteToken },
      member: { id: users.id, name: users.name, image: users.image, upiId: users.upiId },
    })
    .from(groups)
    .innerJoin(groupMembers, eq(groupMembers.groupId, groups.id))
    .innerJoin(users, eq(users.id, groupMembers.userId))
    .where(and(eq(groups.id, id), inArray(groups.id, groupIdsOf(userId))))
    .orderBy(asc(groupMembers.joinedAt), asc(groupMembers.userId));
  if (rows.length === 0) return null;
  return { ...rows[0].group, members: rows.map((row) => row.member) };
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
  const rows = await db
    .select({ id: groups.id, name: groups.name, member: { id: users.id, label: users.name } })
    .from(groups)
    .innerJoin(groupMembers, eq(groupMembers.groupId, groups.id))
    .innerJoin(users, eq(users.id, groupMembers.userId))
    .where(inArray(groups.id, groupIdsOf(userId)))
    .orderBy(desc(groups.createdAt), asc(groups.id), asc(groupMembers.joinedAt), asc(groupMembers.userId));
  const options = new Map<string, { id: string; name: string; members: { id: string; label: string }[] }>();
  for (const { id, name, member } of rows) {
    const option = options.get(id) ?? { id, name, members: [] };
    option.members.push(member);
    options.set(id, option);
  }
  return [...options.values()];
}
