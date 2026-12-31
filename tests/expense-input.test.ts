import { test } from "node:test";
import assert from "node:assert/strict";
import { categoryById } from "../lib/categories.ts";
import { parseExpenseInput, parseGroupExpenseInput, resolveSplits } from "../lib/expense-input.ts";

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

const valid = { amount: " 1,250.50 ", category: "food", description: "  Lunch  ", spentOn: "2026-12-31" };

test("parseExpenseInput returns trimmed values with integer paise", () => {
  assert.deepEqual(parseExpenseInput(form(valid)), {
    ok: true,
    value: { amountPaise: 125050, category: "food", description: "Lunch", spentOn: "2026-12-31" },
  });
});

test("parseExpenseInput rejects a bad amount with a readable error", () => {
  const result = parseExpenseInput(form({ ...valid, amount: "0" }));
  assert.equal(result.ok, false);
  assert.match(result.error, /amount/i);
});

test("parseExpenseInput rejects an unknown category", () => {
  const result = parseExpenseInput(form({ ...valid, category: "crypto" }));
  assert.equal(result.ok, false);
  assert.match(result.error, /category/i);
});

test("parseExpenseInput rejects an invalid date", () => {
  const result = parseExpenseInput(form({ ...valid, spentOn: "2026-02-30" }));
  assert.equal(result.ok, false);
  assert.match(result.error, /date/i);
});

test("a note is required, for personal and group expenses", () => {
  for (const description of ["", "   "]) {
    const expected = { ok: false, error: "Add a note, like Dinner at Dominos." };
    assert.deepEqual(parseExpenseInput(form({ ...valid, description })), expected);
    assert.deepEqual(parseGroupExpenseInput(groupForm({ ...groupValid, description }, ["u1"])), expected);
  }
});

test("parseExpenseInput allows a 200-character description and rejects 201", () => {
  assert.equal(parseExpenseInput(form({ ...valid, description: "x".repeat(200) })).ok, true);
  const result = parseExpenseInput(form({ ...valid, description: "x".repeat(201) }));
  assert.equal(result.ok, false);
  assert.match(result.error, /200/);
});

test("categoryById falls back to other for unknown ids", () => {
  assert.equal(categoryById("food").label, "Food");
  assert.equal(categoryById("nope").id, "other");
});

function groupForm(fields: Record<string, string>, members: string[] = [], values: Record<string, string> = {}): FormData {
  const data = form(fields);
  for (const member of members) data.append("member", member);
  for (const [userId, value] of Object.entries(values)) data.set(`value:${userId}`, value);
  return data;
}

const groupValid = { ...valid, paidBy: "u1", splitType: "equal" };

test("parseGroupExpenseInput splits equally among the selected members", () => {
  const result = parseGroupExpenseInput(groupForm(groupValid, ["u3", "u1", "u2"]));
  assert.equal(result.ok, true);
  assert.equal(result.value.paidBy, "u1");
  assert.equal(result.value.splitType, "equal");
  assert.equal(result.value.amountPaise, 125050);
  assert.deepEqual(
    result.value.splits.map((s) => [s.userId, s.sharePaise]),
    [
      ["u1", 41684],
      ["u2", 41683],
      ["u3", 41683],
    ],
  );
});

test("parseGroupExpenseInput reads exact amounts and leaves out blank or zero ones", () => {
  const result = parseGroupExpenseInput(
    groupForm(
      { ...valid, amount: "100", paidBy: "u1", splitType: "exact" },
      [],
      { u1: "40", u2: "60", u3: "", u4: "0.00" },
    ),
  );
  assert.deepEqual(result, {
    ok: true,
    value: {
      amountPaise: 10000,
      category: "food",
      description: "Lunch",
      spentOn: "2026-12-31",
      paidBy: "u1",
      splitType: "exact",
      splits: [
        { userId: "u1", sharePaise: 4000, percentBp: null },
        { userId: "u2", sharePaise: 6000, percentBp: null },
      ],
    },
  });
});

test("parseGroupExpenseInput reads percentages with two decimals as basis points", () => {
  const result = parseGroupExpenseInput(
    groupForm({ ...valid, amount: "100", splitType: "percent" }, [], { u1: "12.5", u2: "87.5" }),
  );
  assert.equal(result.ok, true);
  assert.deepEqual(
    result.value.splits.map((s) => [s.userId, s.sharePaise, s.percentBp]),
    [
      ["u1", 1250, 1250],
      ["u2", 8750, 8750],
    ],
  );
});

test("parseGroupExpenseInput rejects a wrong percent total and bad split values", () => {
  const short = parseGroupExpenseInput(
    groupForm({ ...valid, amount: "100", splitType: "percent" }, [], { u1: "40", u2: "50" }),
  );
  assert.deepEqual(short, { ok: false, error: "Percentages add up to 90%, not 100%." });

  for (const value of ["abc", "-5", "1.234"]) {
    const result = parseGroupExpenseInput(
      groupForm({ ...valid, amount: "100", splitType: "exact" }, [], { u1: value }),
    );
    assert.deepEqual(result, { ok: false, error: "Check the split values." }, value);
  }

  const unknownType = parseGroupExpenseInput(groupForm({ ...groupValid, splitType: "shares" }, ["u1"]));
  assert.deepEqual(unknownType, { ok: false, error: "Check the split values." });
});

test("parseGroupExpenseInput asks for at least one member and still checks the base fields", () => {
  assert.deepEqual(parseGroupExpenseInput(groupForm(groupValid, [])), {
    ok: false,
    error: "Choose who to split with.",
  });
  const badAmount = parseGroupExpenseInput(groupForm({ ...groupValid, amount: "0" }, ["u1"]));
  assert.equal(badAmount.ok, false);
  assert.match(badAmount.error, /amount/i);
});

test("a very long split value is refused quickly", () => {
  const start = performance.now();
  const result = resolveSplits("exact", 100, [], { x: "1".repeat(50_000) + "a" });
  assert.deepEqual(result, { ok: false, error: "Check the split values." });
  assert.ok(performance.now() - start < 500);
});
