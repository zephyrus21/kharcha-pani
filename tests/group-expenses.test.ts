import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { eq, inArray } from "drizzle-orm";
import { db } from "../db/index.ts";
import { expenses, groups, users } from "../db/schema.ts";
import {
  createGroupExpense,
  createPersonalExpense,
  deleteGroupExpense,
  deletePersonalExpense,
  getGroupExpense,
  getMonth,
  getPersonalExpense,
  updateGroupExpense,
  updatePersonalExpense,
} from "../lib/expenses.ts";
import type { GroupExpenseInput } from "../lib/expense-input.ts";
import { createGroup, getGroup, getGroupLedger, joinGroup, listGroups } from "../lib/groups.ts";
import { computeSplits, type SplitType } from "../lib/split.ts";
import { testAccount } from "./fixtures.ts";

const [a, b, c, outsider] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
const ids = [a, b, c, outsider];

function groupInput(options: {
  amountPaise: number;
  paidBy: string;
  splitType: SplitType;
  entries: { userId: string; value: number }[];
  spentOn?: string;
  description?: string;
}): GroupExpenseInput {
  const result = computeSplits(options.splitType, options.amountPaise, options.entries);
  if (!result.ok) throw new Error(result.error);
  return {
    amountPaise: options.amountPaise,
    category: "food",
    description: options.description ?? "Dinner",
    spentOn: options.spentOn ?? "2026-09-01",
    paidBy: options.paidBy,
    splitType: options.splitType,
    splits: result.splits,
  };
}

// Creates a group with a, b and c as members (outsider is not in it).
async function newGroup(name: string): Promise<string> {
  const id = await createGroup(a, name);
  const group = await getGroup(a, id);
  assert.ok(group?.inviteToken);
  assert.equal(await joinGroup(b, group.inviteToken), id);
  assert.equal(await joinGroup(c, group.inviteToken), id);
  return id;
}

async function groupExpenseCount(groupId: string): Promise<number> {
  return (await db.select().from(expenses).where(eq(expenses.groupId, groupId))).length;
}

before(async () => {
  await db.insert(users).values(ids.map((id) => ({ id, ...testAccount() })));
});

after(async () => {
  try {
    // Expenses go with their group (cascade); personal ones are removed by creator.
    await db.delete(expenses).where(inArray(expenses.createdBy, ids));
    await db.delete(groups).where(inArray(groups.createdBy, ids));
    await db.delete(users).where(inArray(users.id, ids));
  } finally {
    await db.$client.end();
  }
});

test("equal, exact and percent group expenses are stored and their splits add up to the total", async () => {
  const groupId = await newGroup("Split types");

  const equalId = await createGroupExpense(
    a,
    groupId,
    groupInput({ amountPaise: 10000, paidBy: a, splitType: "equal", entries: [a, b, c].map((userId) => ({ userId, value: 0 })) }),
  );
  const exactId = await createGroupExpense(
    a,
    groupId,
    groupInput({
      amountPaise: 10000,
      paidBy: b,
      splitType: "exact",
      entries: [
        { userId: a, value: 5000 },
        { userId: b, value: 3000 },
        { userId: c, value: 2000 },
      ],
    }),
  );
  const percentId = await createGroupExpense(
    a,
    groupId,
    groupInput({
      amountPaise: 10001,
      paidBy: c,
      splitType: "percent",
      entries: [
        { userId: a, value: 3333 },
        { userId: b, value: 3333 },
        { userId: c, value: 3334 },
      ],
    }),
  );
  assert.ok(equalId && exactId && percentId);

  const equal = await getGroupExpense(b, equalId);
  assert.equal(equal?.splitType, "equal");
  assert.deepEqual(equal?.splits.map((s) => s.sharePaise).sort((x, y) => y - x), [3334, 3333, 3333]);
  assert.ok(equal?.splits.every((s) => s.percentBp === null));

  const exact = await getGroupExpense(b, exactId);
  assert.equal(exact?.splits.reduce((acc, s) => acc + s.sharePaise, 0), 10000);

  const percent = await getGroupExpense(b, percentId);
  assert.equal(percent?.amountPaise, 10001);
  assert.equal(percent?.splits.reduce((acc, s) => acc + s.sharePaise, 0), 10001);
  const byUser = new Map(percent?.splits.map((s) => [s.userId, s]));
  assert.deepEqual(
    [byUser.get(a)?.sharePaise, byUser.get(b)?.sharePaise, byUser.get(c)?.sharePaise],
    [3333, 3333, 3335],
  );
  assert.deepEqual([byUser.get(a)?.percentBp, byUser.get(c)?.percentBp], [3333, 3334]);
});

test("an outsider cannot create, read, update, delete or see the ledger of a group", async () => {
  const groupId = await newGroup("Private group");
  const existing = await createGroupExpense(
    a,
    groupId,
    groupInput({ amountPaise: 900, paidBy: a, splitType: "equal", entries: [{ userId: a, value: 0 }, { userId: b, value: 0 }] }),
  );
  assert.ok(existing);
  const input = groupInput({ amountPaise: 900, paidBy: a, splitType: "equal", entries: [{ userId: a, value: 0 }, { userId: b, value: 0 }] });

  assert.equal(await createGroupExpense(outsider, groupId, input), null);
  assert.equal(await createGroupExpense(outsider, "not-a-uuid", input), null);
  assert.equal(await getGroupExpense(outsider, existing), null);
  assert.equal(await updateGroupExpense(outsider, existing, { ...input, description: "Hijacked" }), false);
  assert.equal(await deleteGroupExpense(outsider, existing), false);
  assert.equal(await getGroupLedger(outsider, groupId), null);

  const row = await getGroupExpense(a, existing);
  assert.equal(row?.description, "Dinner");
});

test("an outsider as payer or in the split is rejected and nothing is written", async () => {
  const groupId = await newGroup("Guarded");
  const before = await groupExpenseCount(groupId);

  const outsiderPays = groupInput({ amountPaise: 500, paidBy: outsider, splitType: "equal", entries: [{ userId: a, value: 0 }] });
  assert.equal(await createGroupExpense(a, groupId, outsiderPays), null);

  const outsiderShares = groupInput({
    amountPaise: 500,
    paidBy: a,
    splitType: "exact",
    entries: [
      { userId: a, value: 200 },
      { userId: outsider, value: 300 },
    ],
  });
  assert.equal(await createGroupExpense(a, groupId, outsiderShares), null);
  assert.equal(await groupExpenseCount(groupId), before);

  const id = await createGroupExpense(a, groupId, groupInput({ amountPaise: 500, paidBy: a, splitType: "equal", entries: [{ userId: a, value: 0 }] }));
  assert.ok(id);
  assert.equal(await updateGroupExpense(a, id, outsiderPays), false);
  const row = await getGroupExpense(a, id);
  assert.equal(row?.paidBy, a);
  assert.equal(row?.amountPaise, 500);
});

test("any member can edit and delete a group expense, and created_by never changes", async () => {
  const groupId = await newGroup("Members edit");
  const id = await createGroupExpense(
    a,
    groupId,
    groupInput({ amountPaise: 1000, paidBy: a, splitType: "equal", entries: [{ userId: a, value: 0 }, { userId: b, value: 0 }] }),
  );
  assert.ok(id);

  const edited = groupInput({
    amountPaise: 1200,
    paidBy: b,
    splitType: "exact",
    entries: [
      { userId: b, value: 700 },
      { userId: c, value: 500 },
    ],
    description: "Edited by B",
  });
  assert.equal(await updateGroupExpense(b, id, edited), true);

  const row = await getGroupExpense(c, id);
  assert.equal(row?.description, "Edited by B");
  assert.equal(row?.paidBy, b);
  assert.equal(row?.amountPaise, 1200);
  assert.equal(row?.createdBy, a);
  assert.deepEqual(
    row?.splits.map((s) => [s.userId, s.sharePaise]).sort(),
    [
      [b, 700],
      [c, 500],
    ].sort(),
  );

  assert.equal(await deleteGroupExpense(c, id), true);
  assert.equal(await getGroupExpense(a, id), null);
});

test("personal and group functions cannot touch each other's expenses", async () => {
  const groupId = await newGroup("Separation");
  const groupRow = await createGroupExpense(
    a,
    groupId,
    groupInput({ amountPaise: 400, paidBy: a, splitType: "equal", entries: [{ userId: a, value: 0 }] }),
  );
  const personalId = await createPersonalExpense(a, {
    amountPaise: 400,
    category: "food",
    description: "Solo",
    spentOn: "2026-09-02",
  });
  assert.ok(groupRow);

  const personalInput = { amountPaise: 1, category: "food", description: "Moved", spentOn: "2026-09-02" };
  assert.equal(await getPersonalExpense(a, groupRow), null);
  assert.equal(await updatePersonalExpense(a, groupRow, personalInput), false);
  assert.equal(await deletePersonalExpense(a, groupRow), false);

  const groupInputFor = groupInput({ amountPaise: 1, paidBy: a, splitType: "equal", entries: [{ userId: a, value: 0 }] });
  assert.equal(await getGroupExpense(a, personalId), null);
  assert.equal(await updateGroupExpense(a, personalId, groupInputFor), false);
  assert.equal(await deleteGroupExpense(a, personalId), false);

  assert.equal((await getPersonalExpense(a, personalId))?.description, "Solo");
  assert.equal((await getGroupExpense(a, groupRow))?.amountPaise, 400);
});

test("ledger nets and simplified debts are right after two expenses", async () => {
  const groupId = await newGroup("Ledger");
  // A pays 3000 split equally between A, B, C: 1000 each.
  await createGroupExpense(
    a,
    groupId,
    groupInput({
      amountPaise: 3000,
      paidBy: a,
      splitType: "equal",
      entries: [a, b, c].map((userId) => ({ userId, value: 0 })),
    }),
  );
  // B pays 1500 exactly: A owes 500, C owes 1000.
  await createGroupExpense(
    a,
    groupId,
    groupInput({
      amountPaise: 1500,
      paidBy: b,
      splitType: "exact",
      entries: [
        { userId: a, value: 500 },
        { userId: c, value: 1000 },
      ],
      description: "Snacks",
    }),
  );

  const ledger = await getGroupLedger(c, groupId);
  assert.ok(ledger);
  const net = new Map(ledger.net.map((n) => [n.userId, n.paise]));
  assert.equal(net.get(a), 1500);
  assert.equal(net.get(b), 500);
  assert.equal(net.get(c), -2000);

  assert.deepEqual(
    ledger.debts.map((d) => [d.from, d.to, d.paise]).sort(),
    [
      [c, a, 1500],
      [c, b, 500],
    ].sort(),
  );

  assert.equal(ledger.items.length, 2);
  assert.equal(ledger.items[0].description, "Snacks");
  assert.equal(ledger.items[0].mySharePaise, 1000);
  assert.equal(ledger.items[1].mySharePaise, 1000);
  assert.equal(ledger.items[1].paidBy, a);
});

test("getMonth counts only my share of a group expense, including when someone else paid", async () => {
  const groupId = await newGroup("Monthly");
  await createGroupExpense(
    a,
    groupId,
    groupInput({
      amountPaise: 3000,
      paidBy: b,
      splitType: "equal",
      entries: [a, b, c].map((userId) => ({ userId, value: 0 })),
      spentOn: "2026-10-05",
      description: "Cab",
    }),
  );

  const month = await getMonth(a, "2026-10");
  assert.equal(month.totalPaise, 1000);
  assert.deepEqual(month.byCategory, [{ category: "food", paise: 1000 }]);
  const item = month.items.find((row) => row.description === "Cab");
  assert.equal(item?.sharePaise, 1000);
  assert.equal(item?.groupName, "Monthly");
});

test("listGroups gives each group's own net for me", async () => {
  // A pays 3000 for A and B: B owes A 1500.
  const first = await newGroup("First net");
  await createGroupExpense(
    a,
    first,
    groupInput({
      amountPaise: 3000,
      paidBy: a,
      splitType: "exact",
      entries: [
        { userId: a, value: 1500 },
        { userId: b, value: 1500 },
      ],
    }),
  );
  // B pays 1000 with A's share 400: A owes B 400.
  const second = await newGroup("Second net");
  await createGroupExpense(
    a,
    second,
    groupInput({
      amountPaise: 1000,
      paidBy: b,
      splitType: "exact",
      entries: [
        { userId: a, value: 400 },
        { userId: b, value: 600 },
      ],
    }),
  );

  const listed = new Map((await listGroups(a)).map((g) => [g.id, g]));
  assert.equal(listed.get(first)?.netPaise, 1500);
  assert.equal(listed.get(second)?.netPaise, -400);
});
