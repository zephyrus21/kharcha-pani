import { test } from "node:test";
import assert from "node:assert/strict";
import { CATEGORIES } from "../lib/categories.ts";
import { parseTheme } from "../lib/theme.ts";
import { LINE, waterLevel } from "../lib/water.ts";

test("parseTheme accepts light and dark; anything else is auto", () => {
  assert.equal(parseTheme("light"), "light");
  assert.equal(parseTheme("dark"), "dark");
  for (const value of [undefined, "", "DARK", "auto", '"><script>', ["dark"]]) assert.equal(parseTheme(value), "auto");
});

test("waterLevel reaches the line at last month's total and never overflows", () => {
  assert.equal(waterLevel(0, 100), 0);
  assert.equal(waterLevel(50, 100), LINE / 2);
  assert.equal(waterLevel(100, 100), LINE);
  assert.ok(waterLevel(110, 100) > LINE);
  assert.equal(waterLevel(100000, 100), 97);
  assert.equal(waterLevel(1, 1000000), 4);
  assert.equal(waterLevel(100, 0), 58);
});

test("every category has its own colour", () => {
  assert.equal(new Set(CATEGORIES.map((c) => c.color)).size, CATEGORIES.length);
});
