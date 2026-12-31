import { randomInt } from "node:crypto";

// A unique stored-form Indian mobile and a dummy hash: enough for DB tests, and no scrypt cost.
export function testAccount() {
  return {
    name: "Test",
    phone: `+919${String(randomInt(1e9)).padStart(9, "0")}`,
    passwordHash: "dummy-hash",
  };
}
