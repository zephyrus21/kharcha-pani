import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePhone } from "../lib/phone.ts";

test("parsePhone accepts Indian mobile formats and stores +91 form", () => {
  assert.equal(parsePhone("98765 43210"), "+919876543210");
  assert.equal(parsePhone("09876543210"), "+919876543210");
  assert.equal(parsePhone("+91 98765-43210"), "+919876543210");
  assert.equal(parsePhone("919876543210"), "+919876543210");
  assert.equal(parsePhone("(98765) 43210"), "+919876543210");
  assert.equal(parsePhone("9123456789"), "+919123456789");
});

test("parsePhone rejects numbers that are not Indian mobiles", () => {
  assert.equal(parsePhone("12345"), null);
  assert.equal(parsePhone("5876543210"), null);
  assert.equal(parsePhone("98765432101"), null);
  assert.equal(parsePhone("98765abcde"), null);
  assert.equal(parsePhone(""), null);
  assert.equal(parsePhone("   "), null);
});

test("parsePhone rejects non-strings", () => {
  assert.equal(parsePhone(9876543210), null);
  assert.equal(parsePhone(null), null);
  assert.equal(parsePhone(undefined), null);
  assert.equal(parsePhone({}), null);
});
