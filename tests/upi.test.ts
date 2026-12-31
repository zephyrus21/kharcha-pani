import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { db } from "../db/index.ts";
import { groups, users } from "../db/schema.ts";
import { createAccount, getOwnDetails, setOwnUpiId } from "../lib/accounts.ts";
import { createGroup, getGroup, joinGroup } from "../lib/groups.ts";
import { parseUpiId, upiIdFromQr, upiLink } from "../lib/upi.ts";

const ids: string[] = [];
const groupIds: string[] = [];

async function person(name: string) {
  const made = await createAccount({ name, phone: `9${String(randomInt(1e9)).padStart(9, "0")}`, password: "correct horse" });
  if (!made.ok) assert.fail(made.error);
  ids.push(made.id);
  return made.id;
}

after(async () => {
  try {
    await db.delete(groups).where(inArray(groups.id, groupIds));
    await db.delete(users).where(inArray(users.id, ids));
  } finally {
    await db.$client.end();
  }
});

test("parseUpiId accepts real IDs, trims and lowercases", () => {
  assert.equal(parseUpiId(" Ravi.K-1_x@OkAxis "), "ravi.k-1_x@okaxis");
  assert.equal(parseUpiId("9876543210@ybl"), "9876543210@ybl");
});

test("parseUpiId refuses anything that is not an ID", () => {
  const bad = ["", "ravi", "@okaxis", "ravi@", "a b@ybl", "ravi@mail.com", "a@b@c", "ravi&am=1@ybl", "ravi@ybl?am=1", "x".repeat(300) + "@ybl", null, 5];
  for (const value of bad) assert.equal(parseUpiId(value), null, String(value));
});

test("upiIdFromQr reads payment links and plain IDs only", () => {
  assert.equal(upiIdFromQr("upi://pay?pa=Ravi%40okaxis&pn=Ravi&am=5"), "ravi@okaxis");
  assert.equal(upiIdFromQr("UPI://pay?pn=Ravi&pa=ravi@okaxis"), "ravi@okaxis");
  assert.equal(upiIdFromQr("ravi@okaxis"), "ravi@okaxis");
  for (const text of ["https://evil.example/?pa=ravi@okaxis", "upi://pay?pn=Ravi", "upi://mandate?pa=ravi@okaxis", "hello", ""])
    assert.equal(upiIdFromQr(text), null, text);
});

test("upiLink fills in the amount and escapes names", () => {
  assert.equal(
    upiLink({ upiId: "ravi@okaxis", name: "Ravi & Co", paise: 49950, note: 'Goa "Trip"' }),
    "upi://pay?pa=ravi@okaxis&pn=Ravi%20%26%20Co&cu=INR&tn=Goa%20%22Trip%22&am=499.50",
  );
  assert.ok(!upiLink({ upiId: "ravi@okaxis", name: "Ravi", paise: null, note: "x" }).includes("am="));
});

test("UPI ID can be saved, changed and removed; a bad one changes nothing", async () => {
  const [me, other] = [await person("Asha"), await person("Zed")];
  assert.equal(await setOwnUpiId(me, "Asha@ybl"), true);
  assert.equal((await getOwnDetails(me)).upiId, "asha@ybl");
  assert.equal(await setOwnUpiId(me, "nonsense"), false);
  assert.equal((await getOwnDetails(me)).upiId, "asha@ybl");
  assert.equal((await getOwnDetails(other)).upiId, null);
  assert.equal(await setOwnUpiId(me, "  "), true);
  assert.equal((await getOwnDetails(me)).upiId, null);
});

test("only members of a shared group see a UPI ID", async () => {
  const [me, friend, stranger] = [await person("Asha"), await person("Ravi"), await person("Out")];
  await setOwnUpiId(friend, "ravi@okaxis");
  const id = await createGroup(me, "UPI");
  groupIds.push(id!);
  const [row] = await db.select().from(groups).where(eq(groups.id, id!));
  await joinGroup(friend, row.inviteToken!);
  assert.equal((await getGroup(me, id!))?.members.find((m) => m.id === friend)?.upiId, "ravi@okaxis");
  assert.equal(await getGroup(stranger, id!), null);
});
