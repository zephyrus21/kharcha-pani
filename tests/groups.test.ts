import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { inArray } from "drizzle-orm";
import { db } from "../db/index.ts";
import { groups, users } from "../db/schema.ts";
import {
  createGroup,
  getGroup,
  getInvite,
  joinGroup,
  listGroupOptions,
  listGroups,
  setInvite,
} from "../lib/groups.ts";
import { newInviteToken } from "../lib/invite.ts";
import { testAccount } from "./fixtures.ts";

const creator = crypto.randomUUID();
const member = crypto.randomUUID();
const stranger = crypto.randomUUID();
const ids = [creator, member, stranger];

async function tokenOf(userId: string, groupId: string): Promise<string> {
  const group = await getGroup(userId, groupId);
  assert.ok(group?.inviteToken, "group should have a token");
  return group.inviteToken;
}

before(async () => {
  await db.insert(users).values(
    ids.map((id) => ({ id, ...testAccount() })),
  );
});

after(async () => {
  try {
    // group_member rows go with their group (ON DELETE CASCADE).
    await db.delete(groups).where(inArray(groups.createdBy, ids));
    await db.delete(users).where(inArray(users.id, ids));
  } finally {
    await db.$client.end();
  }
});

test("createGroup makes the creator a member and stores a 43-character token", async () => {
  const id = await createGroup(creator, "Goa");
  const group = await getGroup(creator, id);
  assert.ok(group);
  assert.equal(group.name, "Goa");
  assert.equal(group.createdBy, creator);
  assert.match(group.inviteToken ?? "", /^[A-Za-z0-9_-]{43}$/);
  assert.deepEqual(group.members.map((m) => m.id), [creator]);
});

test("a non-member gets null, does not see the group, and malformed IDs give null", async () => {
  const id = await createGroup(creator, "Private");
  assert.equal(await getGroup(stranger, id), null);
  assert.equal((await listGroups(stranger)).some((g) => g.id === id), false);
  assert.equal(await getGroup(creator, "not-a-uuid"), null);
  assert.equal(await getGroup(stranger, "'; drop table group; --"), null);
});

test("joining twice leaves one membership and returns the same group ID", async () => {
  const id = await createGroup(creator, "Trip");
  const token = await tokenOf(creator, id);

  assert.equal(await joinGroup(member, token), id);
  assert.equal(await joinGroup(member, token), id);

  const group = await getGroup(member, id);
  assert.deepEqual(group?.members.map((m) => m.id).sort(), [creator, member].sort());
  const listed = (await listGroups(member)).find((g) => g.id === id);
  assert.equal(listed?.memberCount, 2);
});

test("revoke and regenerate invalidate the old token at once", async () => {
  const id = await createGroup(creator, "Flat");
  const first = await tokenOf(creator, id);

  assert.equal(await setInvite(creator, id, "regenerate"), true);
  const second = await tokenOf(creator, id);
  assert.notEqual(second, first);
  assert.equal(await getInvite(first), null);
  assert.equal(await joinGroup(stranger, first), null);
  assert.deepEqual(await getInvite(second), { groupId: id, name: "Flat", memberCount: 1 });
  assert.equal(await joinGroup(stranger, second), id);

  assert.equal(await setInvite(creator, id, "revoke"), true);
  assert.equal((await getGroup(creator, id))?.inviteToken, null);
  assert.equal(await getInvite(second), null);
  assert.equal(await joinGroup(stranger, second), null);
});

test("a non-creator member and a non-member get false from setInvite and the token is unchanged", async () => {
  const id = await createGroup(creator, "Club");
  const token = await tokenOf(creator, id);
  assert.equal(await joinGroup(member, token), id);

  assert.equal(await setInvite(member, id, "regenerate"), false);
  assert.equal(await setInvite(member, id, "revoke"), false);
  assert.equal(await setInvite(stranger, id, "revoke"), false);
  assert.equal(await setInvite(creator, id, "delete" as never), false);
  assert.equal(await tokenOf(creator, id), token);
});

test("an empty or malformed token gives null and never matches a revoked group", async () => {
  const id = await createGroup(creator, "Revoked");
  assert.equal(await setInvite(creator, id, "revoke"), true);

  for (const bad of ["", "short", "a".repeat(42), "a".repeat(43) + "!", "../../etc"]) {
    assert.equal(await getInvite(bad), null, `getInvite(${JSON.stringify(bad)})`);
    assert.equal(await joinGroup(stranger, bad), null, `joinGroup(${JSON.stringify(bad)})`);
  }
  assert.equal(await setInvite(creator, "not-a-uuid", "revoke"), false);
});

test("newInviteToken values are stored unchanged through regenerate", async () => {
  const id = await createGroup(creator, "Check");
  assert.equal(await setInvite(creator, id, "regenerate"), true);
  const token = await tokenOf(creator, id);
  assert.notEqual(token, newInviteToken());
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
});

test("listGroupOptions gives only my groups, newest first, with everyone in them", async () => {
  const [me, friend] = [crypto.randomUUID(), crypto.randomUUID()];
  await db.insert(users).values([me, friend].map((id) => ({ id, ...testAccount() })));
  ids.push(me, friend);
  const older = await createGroup(me, "Older");
  const newer = await createGroup(friend, "Newer");
  await joinGroup(me, await tokenOf(friend, newer));
  await createGroup(friend, "Not mine");
  const options = await listGroupOptions(me);
  assert.deepEqual(options.map((g) => [g.id, g.members.map((m) => m.id)]), [
    [newer, [friend, me]],
    [older, [me]],
  ]);
});
