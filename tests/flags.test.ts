import { test } from "node:test";
import assert from "node:assert/strict";
import { recurringEnabled } from "../lib/flags.ts";

test("repeating expenses are off unless RECURRING_ENABLED is exactly true", () => {
  for (const value of [undefined, "", "false", "0", "1", "TRUE"]) {
    if (value === undefined) delete process.env.RECURRING_ENABLED;
    else process.env.RECURRING_ENABLED = value;
    assert.equal(recurringEnabled(), false, String(value));
  }
  process.env.RECURRING_ENABLED = "true";
  assert.equal(recurringEnabled(), true);
});
