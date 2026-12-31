import { test } from "node:test";
import assert from "node:assert/strict";
import { isCronRequest } from "../lib/cron.ts";

test("isCronRequest accepts only the exact bearer secret", () => {
  assert.equal(isCronRequest("Bearer s3cret-value", "s3cret-value"), true);
  assert.equal(isCronRequest("Bearer wrong-value!", "s3cret-value"), false);
  assert.equal(isCronRequest("Bearer s3cret-value ", "s3cret-value"), false);
  assert.equal(isCronRequest("s3cret-value", "s3cret-value"), false);
  assert.equal(isCronRequest("Basic s3cret-value", "s3cret-value"), false);
});

test("isCronRequest refuses a missing header", () => {
  assert.equal(isCronRequest(null, "s3cret-value"), false);
});

test("isCronRequest refuses when the secret is missing or blank, even for a matching blank header", () => {
  assert.equal(isCronRequest("Bearer ", undefined), false);
  assert.equal(isCronRequest("Bearer ", ""), false);
  assert.equal(isCronRequest("Bearer ", "   "), false);
  assert.equal(isCronRequest("Bearer    ", "   "), false);
  assert.equal(isCronRequest(null, undefined), false);
});
