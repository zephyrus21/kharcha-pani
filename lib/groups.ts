import { and, asc, desc, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import { db } from "../db/index.ts";
import {
  expenseSplits,
  expenses,
  groupChanges,
  groupMembers,
  groups,
  recurringExpenses,
  recurringSplits,
  settlements,
  users,
} from "../db/schema.ts";
import { netBalances, simplifyDebts } from "./balances.ts";
import { recurringEnabled } from "./flags.ts";
import { allMembers } from "./expenses.ts";
import { createDue } from "./recurring.ts";
import { isUuid } from "./uuid.ts";
import { isInviteToken, newInviteToken } from "./invite.ts";

const KINDS = ["trip", "home", "other"] as const;
export type GroupKind = (typeof KINDS)[number];

export function isGroupKind(value: unknown): value is GroupKind {
  return KINDS.some((kind) => kind === value);
}

export function memberLabel(count: number): string {
  return count === 1 ? "1 member" : `${count} members`;
}

// Someone added by name, without an account.
const isGuest = sql<boolean>`${users.phone} is null`;

const memberCount = sql<number>`(select count(*)::int from ${groupMembers} where ${groupMembers.groupId} = ${groups.id})`;

export async function createGroup(userId: string, name: string, kind: GroupKind = "other"): Promise<string> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(groups)
      .values({ name, kind, createdBy: userId, inviteToken: newInviteToken() })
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
      kind: groups.kind,
      closed: groups.closed,
      hidden: groupMembers.hidden,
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
  const [[member], rows, payments, people] = await Promise.all([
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
        comments: sql<number>`(select count(*)::int from expense_comment c where c.expense_id = expense.id)`,
        edited: sql<boolean>`exists (select 1 from group_change c where c.expense_id = expense.id)`,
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
    // Everyone in the history, including people who have since been removed.
    db
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(
        sql`${users.id} in (
          select paid_by from expense where group_id = ${groupId}
          union select s.user_id from expense_split s join expense e on e.id = s.expense_id where e.group_id = ${groupId}
          union select from_user from settlement where group_id = ${groupId}
          union select to_user from settlement where group_id = ${groupId}
        )`,
      ),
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
  const items = rows.map((e) => ({ ...e, mySharePaise: e.shares[userId] ?? 0 }));
  const names: Record<string, string | undefined> = Object.fromEntries(people.map((p) => [p.id, p.name]));
  return { net, debts: simplifyDebts(net), items, settlements: payments, names };
}

function groupIdsOf(userId: string) {
  return db.select({ id: groupMembers.groupId }).from(groupMembers).where(eq(groupMembers.userId, userId));
}

// Null for non-members. One query: a row per member, each carrying the group.
export async function getGroup(userId: string, id: string) {
  if (!isUuid(id)) return null;
  const rows = await db
    .select({
      group: { id: groups.id, name: groups.name, kind: groups.kind, closed: groups.closed, createdBy: groups.createdBy, inviteToken: groups.inviteToken },
      hidden: groupMembers.hidden,
      member: { id: users.id, name: users.name, image: users.image, upiId: users.upiId, guest: isGuest },
    })
    .from(groups)
    .innerJoin(groupMembers, eq(groupMembers.groupId, groups.id))
    .innerJoin(users, eq(users.id, groupMembers.userId))
    .where(and(eq(groups.id, id), inArray(groups.id, groupIdsOf(userId))))
    .orderBy(asc(groupMembers.joinedAt), asc(groupMembers.userId));
  if (rows.length === 0) return null;
  const hidden = rows.some((row) => row.member.id === userId && row.hidden);
  return { ...rows[0].group, hidden, members: rows.map((row) => row.member) };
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

// Creator only. A closed trip has to be opened again first.
export async function setKind(userId: string, groupId: string, kind: unknown): Promise<boolean> {
  if (!isUuid(groupId) || !isGroupKind(kind)) return false;
  const updated = await db
    .update(groups)
    .set({ kind })
    .where(and(eq(groups.id, groupId), eq(groups.createdBy, userId), eq(groups.closed, false)))
    .returning({ id: groups.id });
  return updated.length > 0;
}

// Creator only, and only a trip.
export async function setClosed(userId: string, groupId: string, closed: boolean): Promise<boolean> {
  if (!isUuid(groupId)) return false;
  const updated = await db
    .update(groups)
    .set({ closed })
    .where(and(eq(groups.id, groupId), eq(groups.createdBy, userId), eq(groups.kind, "trip")))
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

// With a guest's ID the person also takes over that guest (see claimGuest). When they can't, they don't join either.
export async function joinGroup(userId: string, token: string, guestId?: string): Promise<string | null> {
  if (!isInviteToken(token)) return null;
  return db.transaction(async (tx) => {
    // The lock makes a concurrent revoke wait, so a join cannot land on a link that was just turned off.
    const [group] = await tx
      .select({ id: groups.id })
      .from(groups)
      .where(eq(groups.inviteToken, token))
      .for(guestId === undefined ? "share" : "no key update")
      .limit(1);
    if (!group) return null;
    if (guestId !== undefined && !(await claimGuest(tx, userId, group.id, guestId))) return null;
    await tx
      .insert(groupMembers)
      .values({ groupId: group.id, userId })
      .onConflictDoNothing();
    return group.id;
  });
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

// Held while people leave or are removed, so the group always keeps a creator who is in it. It is taken before the
// locks in dropMember, and as a weak lock that adding an expense doesn't wait for.
async function lockGroup(tx: Tx, groupId: string) {
  const [group] = await tx
    .select({ createdBy: groups.createdBy })
    .from(groups)
    .where(eq(groups.id, groupId))
    .for("no key update");
  return group;
}

// Adds someone who has no account, for any member. Returns what went wrong, or null.
export async function addGuest(userId: string, groupId: string, name: string): Promise<string | null> {
  const gone = "You are no longer in this group.";
  if (!isUuid(groupId)) return gone;
  return db.transaction(async (tx) => {
    await lockGroup(tx, groupId);
    if (!(await allMembers(tx, groupId, [userId]))) return gone;
    const members = await tx
      .select({ name: users.name })
      .from(groupMembers)
      .innerJoin(users, eq(users.id, groupMembers.userId))
      .where(eq(groupMembers.groupId, groupId));
    if (members.some((m) => m.name.toLowerCase() === name.toLowerCase()))
      return `${name} is already in this group. Add a last name or initial.`;
    const [guest] = await tx.insert(users).values({ name }).returning({ id: users.id });
    await tx.insert(groupMembers).values({ groupId, userId: guest.id });
    return null;
  });
}

// True when the person is in the group, or is part of anything that happened in it.
async function knownTo(q: Pick<Tx, "execute">, groupId: string, userId: string): Promise<boolean> {
  const { rows } = await q.execute<{ known: boolean }>(sql`
    select exists (select 1 from group_member where group_id = ${groupId} and user_id = ${userId})
      or exists (select 1 from expense where group_id = ${groupId} and paid_by = ${userId})
      or exists (select 1 from expense_split s join expense e on e.id = s.expense_id
                 where e.group_id = ${groupId} and s.user_id = ${userId})
      or exists (select 1 from settlement where group_id = ${groupId} and ${userId} in (from_user, to_user))
      or exists (select 1 from recurring_expense where group_id = ${groupId} and paid_by = ${userId})
      or exists (select 1 from recurring_split s join recurring_expense r on r.id = s.recurring_id
                 where r.group_id = ${groupId} and s.user_id = ${userId}) as known`);
  return rows[0].known;
}

// The guests this person could turn out to be. None for someone the group already knows.
export async function guestsToClaim(userId: string, groupId: string): Promise<{ id: string; name: string }[]> {
  if (await knownTo(db, groupId, userId)) return [];
  return db
    .select({ id: users.id, name: users.name })
    .from(groupMembers)
    .innerJoin(users, eq(users.id, groupMembers.userId))
    .where(and(eq(groupMembers.groupId, groupId), isGuest))
    .orderBy(asc(groupMembers.joinedAt), asc(groupMembers.userId));
}

// Hands everything a guest has to a real account, then deletes the guest. Only for someone new to the group: two
// histories could meet in one expense. A guest is only ever in one group, so their ID is enough to find their rows.
// Locks go in the same order as everywhere else: repeating expenses, expenses, then the membership.
async function claimGuest(tx: Tx, userId: string, groupId: string, guestId: string): Promise<boolean> {
  if (await knownTo(tx, groupId, userId)) return false;
  await tx
    .select({ id: recurringExpenses.id })
    .from(recurringExpenses)
    .where(rulesWith(tx, groupId, guestId))
    .orderBy(asc(recurringExpenses.id))
    .for("update");
  await tx
    .select({ id: expenses.id })
    .from(expenses)
    .where(
      or(
        eq(expenses.paidBy, guestId),
        inArray(
          expenses.id,
          tx.select({ id: expenseSplits.expenseId }).from(expenseSplits).where(eq(expenseSplits.userId, guestId)),
        ),
      ),
    )
    .orderBy(asc(expenses.id))
    .for("update");
  const [guest] = await tx
    .select({ id: users.id })
    .from(groupMembers)
    .innerJoin(users, eq(users.id, groupMembers.userId))
    .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, guestId), isGuest))
    .for("update", { of: groupMembers });
  if (!guest) return false;

  await tx.update(expenses).set({ paidBy: userId }).where(eq(expenses.paidBy, guestId));
  await tx.update(expenseSplits).set({ userId }).where(eq(expenseSplits.userId, guestId));
  await tx.update(settlements).set({ fromUser: userId }).where(eq(settlements.fromUser, guestId));
  await tx.update(settlements).set({ toUser: userId }).where(eq(settlements.toUser, guestId));
  await tx.update(recurringExpenses).set({ paidBy: userId }).where(eq(recurringExpenses.paidBy, guestId));
  await tx.update(recurringSplits).set({ userId }).where(eq(recurringSplits.userId, guestId));
  // IDs are random, so one can only appear in the text as that person.
  await tx
    .update(groupChanges)
    .set({
      before: sql`replace(${groupChanges.before}::text, ${guestId}, ${userId})::jsonb`,
      after: sql`replace(${groupChanges.after}::text, ${guestId}, ${userId})::jsonb`,
    })
    .where(eq(groupChanges.groupId, groupId));
  await tx.delete(groupMembers).where(eq(groupMembers.userId, guestId));
  await tx.delete(users).where(eq(users.id, guestId));
  return true;
}

// Repeating expenses this person pays for or shares.
function rulesWith(tx: Tx, groupId: string, memberId: string) {
  return and(
    eq(recurringExpenses.groupId, groupId),
    or(
      eq(recurringExpenses.paidBy, memberId),
      inArray(
        recurringExpenses.id,
        tx.select({ id: recurringSplits.recurringId }).from(recurringSplits).where(eq(recurringSplits.userId, memberId)),
      ),
    ),
  );
}

// Ends a membership when the person is settled up. Their past expenses and payments stay.
// Repeating expenses with them are locked first, then the membership: the same order as everywhere else. An expense
// being added at the same moment then waits, and fails (see allMembers).
async function dropMember(tx: Tx, groupId: string, memberId: string, today: string): Promise<boolean> {
  const membership = and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, memberId));
  const rules = rulesWith(tx, groupId, memberId);
  const theirs = await tx
    .select({ id: recurringExpenses.id })
    .from(recurringExpenses)
    .where(rules)
    .orderBy(asc(recurringExpenses.id))
    .for("update");
  // What is already due counts towards their balance, even if the daily job has not run yet.
  if (recurringEnabled()) for (const rule of theirs) await createDue(tx, rule.id, today);
  const locked = await tx.select({ userId: groupMembers.userId }).from(groupMembers).where(membership).for("update");
  if (locked.length === 0) return false;

  const [{ net }] = await tx
    .select({
      net: sql<number>`(
        (select coalesce(sum(amount_paise), 0) from expense where group_id = ${groupId} and paid_by = ${memberId})
        + (select coalesce(sum(amount_paise), 0) from settlement where group_id = ${groupId} and from_user = ${memberId})
        - (select coalesce(sum(s.share_paise), 0) from expense_split s join expense e on e.id = s.expense_id
           where e.group_id = ${groupId} and s.user_id = ${memberId})
        - (select coalesce(sum(amount_paise), 0) from settlement where group_id = ${groupId} and to_user = ${memberId})
      )`.mapWith(Number),
    })
    .from(groups)
    .where(eq(groups.id, groupId));
  if (net !== 0) return false;

  await tx.delete(groupMembers).where(membership);
  await tx.update(recurringExpenses).set({ paused: true }).where(rules);
  return true;
}

// Creator only, and only for someone else who is settled up.
export async function removeMember(userId: string, groupId: string, memberId: string, today: string): Promise<boolean> {
  if (!isUuid(groupId) || memberId === userId) return false;
  return db.transaction(async (tx) => {
    const group = await lockGroup(tx, groupId);
    if (group?.createdBy !== userId || !(await dropMember(tx, groupId, memberId, today))) return false;
    // They may still have the old link, so a link that is on is replaced. A guest never had it.
    const [guest] = await tx.select({ id: users.id }).from(users).where(and(eq(users.id, memberId), isGuest));
    if (guest) return true;
    await tx
      .update(groups)
      .set({ inviteToken: newInviteToken() })
      .where(and(eq(groups.id, groupId), isNotNull(groups.inviteToken)));
    return true;
  });
}

// For anyone who is settled up. When the creator leaves, whoever with an account has been in the group longest takes over.
export async function leaveGroup(userId: string, groupId: string, today: string): Promise<boolean> {
  if (!isUuid(groupId)) return false;
  return db.transaction(async (tx) => {
    const group = await lockGroup(tx, groupId);
    if (!group || !(await dropMember(tx, groupId, userId, today))) return false;
    const [next] = await tx
      .select({ id: groupMembers.userId })
      .from(groupMembers)
      .innerJoin(users, eq(users.id, groupMembers.userId))
      .where(and(eq(groupMembers.groupId, groupId), isNotNull(users.phone)))
      .orderBy(asc(groupMembers.joinedAt), asc(groupMembers.userId))
      .limit(1);
    // With nobody left the link is turned off, so nobody can join a group without a creator.
    if (!next) await tx.update(groups).set({ inviteToken: null }).where(eq(groups.id, groupId));
    else if (group.createdBy === userId) await tx.update(groups).set({ createdBy: next.id }).where(eq(groups.id, groupId));
    return true;
  });
}

// Only changes my own list.
export async function setHidden(userId: string, groupId: string, hidden: boolean): Promise<void> {
  if (!isUuid(groupId)) return;
  await db
    .update(groupMembers)
    .set({ hidden })
    .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, userId)));
}

// Every group I am in, with its members, for the expense form's "Add to" and "Paid by" fields.
export async function listGroupOptions(userId: string) {
  const rows = await db
    .select({ id: groups.id, name: groups.name, closed: groups.closed, hidden: groupMembers.hidden, member: { id: users.id, label: users.name } })
    .from(groups)
    .innerJoin(groupMembers, eq(groupMembers.groupId, groups.id))
    .innerJoin(users, eq(users.id, groupMembers.userId))
    .where(inArray(groups.id, groupIdsOf(userId)))
    .orderBy(desc(groups.createdAt), asc(groups.id), asc(groupMembers.joinedAt), asc(groupMembers.userId));
  const options = new Map<string, { id: string; name: string; closed: boolean; hidden: boolean; members: { id: string; label: string }[] }>();
  for (const { id, name, closed, hidden, member } of rows) {
    const option = options.get(id) ?? { id, name, closed, hidden: false, members: [] };
    option.members.push(member);
    if (member.id === userId) option.hidden = hidden;
    options.set(id, option);
  }
  return [...options.values()];
}
