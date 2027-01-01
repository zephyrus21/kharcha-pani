import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { db } from "../db/index.ts";
import { users } from "../db/schema.ts";
import { changePassword, checkLogin, createAccount, liveToken, resetPassword } from "../lib/accounts.ts";
import { hashPassword, verifyPassword } from "../lib/password.ts";
import { parsePhone } from "../lib/phone.ts";

const PASSWORD = "correct horse";
const ids: string[] = [];

function newPhone(): string {
  return `+91 9${String(randomInt(1e9)).padStart(9, "0")}`;
}

async function signUp(phone: string, password = PASSWORD): Promise<string> {
  const result = await createAccount({ name: "Asha", phone, password });
  if (!result.ok) assert.fail(result.error);
  ids.push(result.id);
  return result.id;
}

async function rowOf(phone: string) {
  const [row] = await db.select().from(users).where(eq(users.phone, parsePhone(phone)!));
  assert.ok(row, "account row should exist");
  return row;
}

after(async () => {
  try {
    await db.delete(users).where(inArray(users.id, ids));
  } finally {
    await db.$client.end();
  }
});

test("hashPassword round-trips, rejects wrong and malformed values, and salts each hash", async () => {
  const stored = await hashPassword(PASSWORD);
  assert.match(stored, /^scrypt\$131072\$8\$1\$[^$]+\$[^$]+$/);
  assert.equal(await verifyPassword(PASSWORD, stored), true);
  assert.equal(await verifyPassword("wrong password", stored), false);
  assert.equal(await verifyPassword(PASSWORD, "scrypt$131072$8$1$bad"), false);
  assert.equal(await verifyPassword(PASSWORD, "md5$abc$def"), false);
  assert.equal(await verifyPassword(PASSWORD, ""), false);
  assert.notEqual(stored, await hashPassword(PASSWORD));
});

test("sign-up then log in with a different number format", async () => {
  const phone = newPhone();
  const id = await signUp(phone);
  const user = await checkLogin(phone.replace("+91 ", "0"), PASSWORD);
  assert.deepEqual(user, { id, name: "Asha", image: null });
});

test("login returns only id, name and image", async () => {
  const phone = newPhone();
  await signUp(phone);
  const user = await checkLogin(phone, PASSWORD);
  assert.deepEqual(Object.keys(user ?? {}).sort(), ["id", "image", "name"]);
});

test("unknown number, wrong password and bad input all return null", async () => {
  const phone = newPhone();
  await signUp(phone);
  assert.equal(await checkLogin(newPhone(), PASSWORD), null);
  assert.equal(await checkLogin(phone, "wrong password"), null);
  assert.equal(await checkLogin("12345", PASSWORD), null);
  assert.equal(await checkLogin(phone, 12345678), null);
});

test("duplicate sign-up, sequential, leaves one account and a clear message", async () => {
  const phone = newPhone();
  await signUp(phone);
  const again = await createAccount({ name: "Other", phone: phone.replace("+91 ", "0"), password: PASSWORD });
  assert.deepEqual(again, { ok: false, error: "That number already has an account. Log in instead." });
});

test("duplicate sign-up, parallel, leaves one account", async () => {
  const phone = newPhone();
  const results = await Promise.all([
    createAccount({ name: "One", phone, password: PASSWORD }),
    createAccount({ name: "Two", phone: phone.replace("+91 ", "0"), password: PASSWORD }),
  ]);
  for (const r of results) if (r.ok) ids.push(r.id);
  assert.equal(results.filter((r) => r.ok).length, 1);
  const errors = results.filter((r) => !r.ok);
  assert.deepEqual(errors, [{ ok: false, error: "That number already has an account. Log in instead." }]);
  const rows = await db.select().from(users).where(eq(users.phone, parsePhone(phone)!));
  assert.equal(rows.length, 1);
});

test("five wrong passwords lock the account; the correct password then fails until the lock passes", async () => {
  const phone = newPhone();
  await signUp(phone);
  for (let i = 0; i < 5; i++) assert.equal(await checkLogin(phone, "wrong password"), null);

  assert.equal(await checkLogin(phone, PASSWORD), null, "correct password is refused while locked");
  const locked = await rowOf(phone);
  assert.ok(locked.lockedUntil && locked.lockedUntil.getTime() > Date.now(), "lock is in the future");
  assert.ok(locked.lockedUntil.getTime() - Date.now() > 14 * 60_000, "lock lasts about 15 minutes");

  await db.update(users).set({ lockedUntil: new Date(Date.now() - 60_000) }).where(eq(users.id, locked.id));
  assert.ok(await checkLogin(phone, PASSWORD), "works once locked_until has passed");
});

test("a successful login clears the wrong-password counter", async () => {
  const phone = newPhone();
  await signUp(phone);
  for (let i = 0; i < 3; i++) await checkLogin(phone, "wrong password");
  assert.ok(await checkLogin(phone, PASSWORD));
  assert.equal((await rowOf(phone)).failedLogins, 0);
});

test("ten parallel wrong guesses leave the account locked", async () => {
  const phone = newPhone();
  await signUp(phone);
  await Promise.all(Array.from({ length: 10 }, () => checkLogin(phone, "wrong password")));
  assert.equal(await checkLogin(phone, PASSWORD), null);
  const row = await rowOf(phone);
  assert.ok(row.lockedUntil && row.lockedUntil.getTime() > Date.now());
});

test("resetPassword sets a new password, clears the lock, and the old one stops working", async () => {
  const phone = newPhone();
  await signUp(phone);
  for (let i = 0; i < 5; i++) await checkLogin(phone, "wrong password");
  assert.equal(await resetPassword(phone, "brand new pass"), true);
  assert.equal(await checkLogin(phone, PASSWORD), null);
  assert.ok(await checkLogin(phone, "brand new pass"));
});

test("resetPassword returns false for an unknown number", async () => {
  assert.equal(await resetPassword(newPhone(), "brand new pass"), false);
});

test("sign-up refuses passwords that are easy to guess", async () => {
  const error = "That password is too easy to guess. Choose another.";
  for (const password of ["12345678", "Password123", "aaaaaaaa", "9876543210", "+91 98765 43210"])
    assert.deepEqual(await createAccount({ name: "Asha", phone: "9876543210", password }), { ok: false, error });
});

test("a login lasts 30 days at most, and a password reset ends it", async () => {
  const phone = newPhone();
  const id = await signUp(phone);
  const now = Date.now();
  const day = 86_400_000;
  const token = await liveToken({ sub: id }, id, now);
  assert.ok(token);
  assert.deepEqual(await liveToken(token, undefined, now + 29 * day), token);
  assert.equal(await liveToken(token, undefined, now + 31 * day), null);
  assert.equal(await liveToken({ sub: id }, undefined, now), null, "a token from before this check");
  assert.equal(await liveToken({ ...token, sub: crypto.randomUUID() }, undefined, now), null, "a deleted user");

  assert.equal(await resetPassword(phone, "brand new pass"), true);
  assert.equal(await liveToken(token, undefined, now), null);
  assert.ok(await liveToken({ sub: id }, id, now), "logging in again works");
});

test("changePassword needs the current password, ends other logins, and refuses weak ones", async () => {
  const phone = newPhone();
  const id = await signUp(phone);
  const token = await liveToken({ sub: id }, id);
  const error = async (current: unknown, next: unknown) => {
    const result = await changePassword(id, current, next);
    return result.ok ? null : result.error;
  };
  assert.match((await error("wrong password", "brand new pass"))!, /isn't your current password/);
  assert.match((await error(PASSWORD, "short"))!, /8 to 128/);
  assert.match((await error(PASSWORD, "password123"))!, /too easy/);
  assert.match((await error(PASSWORD, parsePhone(phone)))!, /too easy/);
  assert.match((await error(PASSWORD, PASSWORD))!, /the same/);
  assert.ok(await checkLogin(phone, PASSWORD), "nothing changed so far");
  assert.ok(await liveToken(token!), "still logged in");

  assert.deepEqual(await changePassword(id, PASSWORD, "brand new pass"), { ok: true, phone: parsePhone(phone) });
  assert.equal(await checkLogin(phone, PASSWORD), null);
  assert.ok(await checkLogin(phone, "brand new pass"));
  assert.equal(await liveToken(token!), null);
});

test("wrong tries at changePassword lock the account like logging in does", async () => {
  const phone = newPhone();
  const id = await signUp(phone);
  for (let i = 0; i < 5; i++) await changePassword(id, "wrong password", "brand new pass");
  assert.equal((await changePassword(id, PASSWORD, "brand new pass")).ok, false);
  assert.equal(await checkLogin(phone, PASSWORD), null);
});
