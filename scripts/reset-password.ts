// Owner-only: pnpm reset-password <phone>. Prints the new password once; nothing is stored in plain text.
import { randomInt } from "node:crypto";
import { db } from "../db/index.ts";
import { resetPassword } from "../lib/accounts.ts";
import { parsePhone } from "../lib/phone.ts";

const ALPHABET = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function newPassword(length = 12): string {
  return Array.from({ length }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
}

async function main(): Promise<number> {
  const phone = parsePhone(process.argv[2]);
  if (!phone) {
    console.error("Usage: pnpm reset-password <10-digit Indian mobile>");
    return 1;
  }
  const password = newPassword();
  if (!(await resetPassword(phone, password))) {
    console.error("No account has that number.");
    return 1;
  }
  console.log(`New password for ${phone}: ${password}`);
  console.log("Shown once: pass it on.");
  return 0;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .finally(() => db.$client.end());
