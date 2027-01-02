import { randomBytes } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { db } from "../db/index.ts";
import { users } from "../db/schema.ts";
import { hashPassword, verifyPassword } from "./password.ts";
import { parsePhone } from "./phone.ts";
import { parseRupees } from "./money.ts";
import { parseUpiId } from "./upi.ts";

const MAX_NAME = 60;
const MIN_PASSWORD = 8;
const MAX_PASSWORD = 128;
const MAX_FAILED = 5;
const LOCK_MS = 15 * 60_000;
const MAX_SESSION_MS = 30 * 86_400_000;
const COMMON_PASSWORDS = new Set(
  "12345678 123456789 1234567890 87654321 0987654321 11223344 password password1 password12 password123 passw0rd qwertyui qwertyuiop qwerty123 asdfghjkl 1q2w3e4r abcd1234 abc12345 abcdefgh iloveyou welcome1 welcome123 admin123 india123 sunshine princess football".split(" "),
);
const TAKEN = "That number already has an account. Log in instead.";

// Hashed once at startup so an unknown number costs the same as a wrong password.
const dummyHash = hashPassword(randomBytes(16).toString("hex"));

function isValidPassword(value: unknown): value is string {
  return typeof value === "string" && value.length >= MIN_PASSWORD && value.length <= MAX_PASSWORD;
}

// Common passwords, one repeated character, or the account's own number.
function isEasyPassword(password: string, phone: string): boolean {
  return COMMON_PASSWORDS.has(password.toLowerCase()) || /^(.)\1*$/.test(password) || parsePhone(password) === phone;
}

function isUniqueViolation(error: unknown): boolean {
  const e = error as { code?: string; cause?: { code?: string } };
  return e.code === "23505" || e.cause?.code === "23505";
}

export async function createAccount(input: {
  name: unknown;
  phone: unknown;
  password: unknown;
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (name.length === 0 || [...name].length > MAX_NAME)
    return { ok: false, error: `Name must be 1 to ${MAX_NAME} characters.` };
  const phone = parsePhone(input.phone);
  if (!phone) return { ok: false, error: "Enter a valid 10-digit mobile number." };
  if (!isValidPassword(input.password))
    return { ok: false, error: `Password must be ${MIN_PASSWORD} to ${MAX_PASSWORD} characters.` };

  if (isEasyPassword(input.password, phone))
    return { ok: false, error: "That password is too easy to guess. Choose another." };

  // Hash before taking a connection; the unique constraint on phone decides races.
  const passwordHash = await hashPassword(input.password);
  try {
    const [row] = await db
      .insert(users)
      .values({ name, phone, passwordHash })
      .returning({ id: users.id });
    return { ok: true, id: row.id };
  } catch (error) {
    if (isUniqueViolation(error)) return { ok: false, error: TAKEN };
    throw error;
  }
}

export type LoginUser = { id: string; name: string; image: string | null };

// Returns null for every failure, so the caller can say one thing for all of them.
export async function checkLogin(phone: unknown, password: unknown): Promise<LoginUser | null> {
  const normalized = parsePhone(phone);
  if (!normalized || typeof password !== "string") {
    await verifyPassword("", await dummyHash);
    return null;
  }

  // Looked up outside a transaction, so an unknown number never holds a connection while hashing.
  const [found] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.phone, normalized))
    .limit(1);
  if (!found) {
    await verifyPassword(password, await dummyHash);
    return null;
  }

  // The row lock makes parallel guesses queue up, so the counter cannot be raced past.
  return db.transaction(async (tx) => {
    const [user] = await tx
      .select()
      .from(users)
      .where(eq(users.id, found.id))
      .for("update")
      .limit(1);
    if (!user?.passwordHash) return null;
    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) return null;

    const ok = await verifyPassword(password, user.passwordHash);
    if (ok) {
      if (user.failedLogins !== 0 || user.lockedUntil)
        await tx.update(users).set({ failedLogins: 0, lockedUntil: null }).where(eq(users.id, user.id));
      return { id: user.id, name: user.name, image: user.image };
    }

    const failed = user.failedLogins + 1;
    if (failed >= MAX_FAILED)
      await tx
        .update(users)
        .set({ failedLogins: 0, lockedUntil: new Date(Date.now() + LOCK_MS) })
        .where(eq(users.id, user.id));
    else await tx.update(users).set({ failedLogins: failed }).where(eq(users.id, user.id));
    return null;
  });
}

// For the owner's reset script and changePassword. Clears the lock and ends every login. Returns false for an unknown number.
export async function resetPassword(phone: unknown, password: string): Promise<boolean> {
  const normalized = parsePhone(phone);
  if (!normalized || !isValidPassword(password)) return false;
  const passwordHash = await hashPassword(password);
  const updated = await db
    .update(users)
    .set({
      passwordHash,
      failedLogins: 0,
      lockedUntil: null,
      sessionVersion: sql`${users.sessionVersion} + 1`,
    })
    .where(eq(users.phone, normalized))
    .returning({ id: users.id });
  return updated.length > 0;
}

// For the signed-in person. Ends every login, so the caller logs this device in again.
// Wrong tries count towards the same lock as logging in.
export async function changePassword(
  userId: string,
  current: unknown,
  next: unknown,
): Promise<{ ok: true; phone: string } | { ok: false; error: string }> {
  const { phone } = await getOwnDetails(userId);
  if (!isValidPassword(next))
    return { ok: false, error: `New password must be ${MIN_PASSWORD} to ${MAX_PASSWORD} characters.` };
  if (isEasyPassword(next, phone)) return { ok: false, error: "That password is too easy to guess. Choose another." };
  if (next === current) return { ok: false, error: "The new password is the same as the current one." };
  if (!(await checkLogin(phone, current)))
    return { ok: false, error: "That isn't your current password. After 5 wrong tries, wait 15 minutes." };
  await resetPassword(phone, next);
  return { ok: true, phone };
}

type Token = { sub?: string; loginAt?: unknown; version?: unknown };

// Checked on every request. signedInId is set only at login, which stamps the token.
// Null ends the session: 30 days after login, after a password reset, or when the account is gone.
export async function liveToken<T extends Token>(token: T, signedInId?: string, now = Date.now()): Promise<T | null> {
  const id = signedInId ?? token.sub;
  if (!id) return null;
  const [user] = await db.select({ version: users.sessionVersion }).from(users).where(eq(users.id, id)).limit(1);
  if (!user) return null;
  if (signedInId) return { ...token, loginAt: now, version: user.version };
  const fresh = typeof token.loginAt === "number" && now - token.loginAt < MAX_SESSION_MS;
  return fresh && token.version === user.version ? token : null;
}

// The signed-in user's own phone number, UPI ID and monthly budget. Nobody else ever sees the budget.
export async function getOwnDetails(
  userId: string,
): Promise<{ phone: string; upiId: string | null; monthlyBudgetPaise: number | null }> {
  const [row] = await db
    .select({ phone: users.phone, upiId: users.upiId, monthlyBudgetPaise: users.monthlyBudgetPaise })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return { phone: row?.phone ?? "", upiId: row?.upiId ?? null, monthlyBudgetPaise: row?.monthlyBudgetPaise ?? null };
}

// An empty value removes the ID. Returns false, changing nothing, for one that isn't valid.
export async function setOwnUpiId(userId: string, value: string): Promise<boolean> {
  const upiId = value.trim() === "" ? null : parseUpiId(value);
  if (upiId === null && value.trim() !== "") return false;
  await db.update(users).set({ upiId }).where(eq(users.id, userId));
  return true;
}

// An empty value removes the budget. Returns false, changing nothing, for one that isn't a valid amount.
export async function setMonthlyBudget(userId: string, value: string): Promise<boolean> {
  const monthlyBudgetPaise = value.trim() === "" ? null : parseRupees(value);
  if (monthlyBudgetPaise === null && value.trim() !== "") return false;
  await db.update(users).set({ monthlyBudgetPaise }).where(eq(users.id, userId));
  return true;
}
