import { test } from "node:test";
import assert from "node:assert/strict";
import { formatPaise, paiseToRupeeString, parseRupees } from "../lib/money.ts";

test("parseRupees converts rupee strings to integer paise", () => {
  assert.equal(parseRupees("1,250.50"), 125050);
  assert.equal(parseRupees("₹99"), 9900);
  assert.equal(parseRupees(".5"), 50);
  assert.equal(parseRupees("0.29"), 29);
  assert.equal(parseRupees("1."), 100);
});

test("parseRupees rejects empty, zero, negative, over-precise, non-numeric and oversized input", () => {
  for (const input of ["", "0", "0.00", "-5", "1.234", "abc", "1e3", ".", "123456789"]) {
    assert.equal(parseRupees(input), null, `expected null for ${JSON.stringify(input)}`);
  }
});

test("formatPaise uses Indian digit grouping and two decimals", () => {
  assert.equal(formatPaise(12345678), "₹1,23,456.78");
  assert.equal(formatPaise(0), "₹0");
  assert.equal(formatPaise(240000), "₹2,400");
  assert.equal(formatPaise(240050), "₹2,400.50");
});

test("formatPaise keeps the sign for negative amounts", () => {
  assert.equal(formatPaise(-5), "-₹0.05");
});

test("paiseToRupeeString gives the plain string an edit form expects", () => {
  assert.equal(paiseToRupeeString(125050), "1250.50");
  assert.equal(paiseToRupeeString(5), "0.05");
  assert.equal(paiseToRupeeString(9900), "99.00");
});
