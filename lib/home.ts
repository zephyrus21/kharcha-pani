import { and, desc, eq, gte, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "../db/index.ts";
import { expenseSplits, expenses, groups, settlements, users } from "../db/schema.ts";
import { simplifyDebts } from "./balances.ts";
import { daysBefore } from "./dates.ts";
import { canOpen } from "./expenses.ts";

// The category that grew most since the same days of last month, when the rise is big enough to mention.
// Rent and bills are left out: they are fixed. The first days of a month are too few to compare.
export function pickTip(byCategory: { category: string; paise: number; prevPaise: number }[], today: string) {
  if (Number(today.slice(8)) < 5) return null;
  const [top] = byCategory
    .filter((c) => c.category !== "rent" && c.category !== "bills" && c.prevPaise > 0)
    .map((c) => ({ category: c.category, risePaise: c.paise - c.prevPaise, percent: Math.round((c.paise / c.prevPaise - 1) * 100) }))
    .filter((c) => c.risePaise >= 200_00 && c.percent >= 20)
    .sort((a, b) => b.risePaise - a.risePaise);
  return top ?? null;
}

// Personal expenses in these categories added at least twice in 60 days, each with its latest amount.
// The six most frequent, in alphabetical order so that adding one never moves the buttons.
export async function getFrequent(userId: string, today: string, categories: string[]) {
  const rows = await db
    .select({
      id: expenses.id,
      description: expenses.description,
      category: expenses.category,
      amountPaise: expenses.amountPaise,
    })
    .from(expenses)
    .where(
      and(
        eq(expenses.createdBy, userId),
        isNull(expenses.groupId),
        isNull(expenses.recurringId),
        ne(expenses.description, ""),
        inArray(expenses.category, categories),
        gte(expenses.spentOn, daysBefore(today, 60)),
      ),
    )
    .orderBy(desc(expenses.spentOn), desc(expenses.createdAt));
  const found = new Map<string, (typeof rows)[number] & { times: number }>();
  for (const row of rows) {
    const key = `${row.category} ${row.description.toLowerCase()}`;
    const seen = found.get(key);
    if (seen) seen.times++;
    else found.set(key, { ...row, times: 1 });
  }
  return [...found.values()]
    .filter((row) => row.times > 1)
    .sort((a, b) => b.times - a.times)
    .slice(0, 6)
    .sort((a, b) => a.description.toLowerCase().localeCompare(b.description.toLowerCase()));
}

// Who I owe and who owes me, in every group I am in. Each group is simplified on its own, as on its page.
export async function getMyDebts(userId: string) {
  const { rows } = await db.execute<{ group_id: string; group_name: string; user_id: string; name: string; net: string; guest: boolean; invite_token: string | null }>(sql`
    with my as (select group_id from group_member where user_id = ${userId})
    select t.group_id, g.name as group_name, t.user_id, u.name, sum(t.paise)::text as net, u.phone is null as guest, g.invite_token
    from (
      select group_id, paid_by as user_id, amount_paise as paise from expense where group_id in (select group_id from my)
      union all
      select e.group_id, s.user_id, -s.share_paise from expense_split s join expense e on e.id = s.expense_id
        where e.group_id in (select group_id from my)
      union all
      select group_id, from_user, amount_paise from settlement where group_id in (select group_id from my)
      union all
      select group_id, to_user, -amount_paise from settlement where group_id in (select group_id from my)
    ) t
    join "group" g on g.id = t.group_id
    join "user" u on u.id = t.user_id
    group by t.group_id, g.name, g.invite_token, t.user_id, u.name, u.phone
    having sum(t.paise) <> 0`);

  const people = new Map(rows.map((row) => [row.user_id, row]));
  return [...new Set(rows.map((row) => row.group_id))]
    .flatMap((groupId) => {
      const members = rows.filter((row) => row.group_id === groupId);
      return simplifyDebts(members.map((row) => ({ userId: row.user_id, paise: Number(row.net) })))
        .filter((debt) => debt.from === userId || debt.to === userId)
        .map((debt) => {
          const { name, guest } = people.get(debt.from === userId ? debt.to : debt.from)!;
          const { group_name: groupName, invite_token: inviteToken } = members[0];
          return { ...debt, groupId, groupName, inviteToken, name, guest, iOwe: debt.from === userId };
        });
    })
    .sort((a, b) => Number(b.iOwe) - Number(a.iOwe) || b.paise - a.paise);
}

const sender = alias(users, "sender");
const receiver = alias(users, "receiver");

const LATEST = 5;

// The last few things added that involve me: my share of expenses, whoever added them, the whole amount of those
// I paid only for others, and payments to or from me.
export async function getLatest(userId: string) {
  const [added, paid] = await Promise.all([
    db
      .select({
        id: expenses.id,
        description: expenses.description,
        category: expenses.category,
        date: expenses.spentOn,
        createdAt: expenses.createdAt,
        paise: sql<number>`coalesce(nullif(${expenseSplits.sharePaise}, 0), ${expenses.amountPaise})`.mapWith(Number),
        forOthers: sql<boolean>`coalesce(${expenseSplits.sharePaise}, 0) = 0`,
        groupName: groups.name,
        addedBy: sql<string | null>`case when ${expenses.createdBy} <> ${userId} then ${users.name} end`,
        canOpen: canOpen(userId),
      })
      .from(expenses)
      .leftJoin(expenseSplits, and(eq(expenseSplits.expenseId, expenses.id), eq(expenseSplits.userId, userId)))
      .innerJoin(users, eq(users.id, expenses.createdBy))
      .leftJoin(groups, eq(groups.id, expenses.groupId))
      .where(or(ne(expenseSplits.sharePaise, 0), eq(expenses.paidBy, userId)))
      .orderBy(desc(expenses.createdAt))
      .limit(LATEST),
    db
      .select({
        id: settlements.id,
        date: settlements.settledOn,
        createdAt: settlements.createdAt,
        paise: settlements.amountPaise,
        groupName: groups.name,
        fromMe: sql<boolean>`${settlements.fromUser} = ${userId}`,
        sender: sender.name,
        receiver: receiver.name,
      })
      .from(settlements)
      .innerJoin(groups, eq(groups.id, settlements.groupId))
      .innerJoin(sender, eq(sender.id, settlements.fromUser))
      .innerJoin(receiver, eq(receiver.id, settlements.toUser))
      .where(or(eq(settlements.fromUser, userId), eq(settlements.toUser, userId)))
      .orderBy(desc(settlements.createdAt))
      .limit(LATEST),
  ]);
  return [
    ...added.map((row) => ({ kind: "expense" as const, ...row })),
    ...paid.map((row) => ({ kind: "payment" as const, ...row })),
  ]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, LATEST);
}
