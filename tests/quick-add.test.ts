import { test } from "node:test";
import assert from "node:assert/strict";
import { CATEGORIES, type Category } from "../lib/categories.ts";
import { parseQuickAdd } from "../lib/quick-add.ts";

const TODAY = "2026-12-22"; // a Tuesday
const list: Category[] = CATEGORIES.map(({ id, label, emoji }) => ({ id, label, emoji, budgetPaise: null, state: "active" }));
const read = (text: string, past: [string, string][] = [], categories = list) => parseQuickAdd(text, TODAY, categories, past);

test("quick add keeps the price out of the note, however it is written", () => {
  for (const text of [
    "250 chai", "chai 250", "₹250 chai", "₹ 250 chai", "chai ₹250", "rs 250 chai", "rs.250 chai", "Rs. 250 chai", "chai rs.250",
    "chai 250rs", "chai 250 rs.", "250rs chai", "chai 250/-", "chai 250 /-", "chai Rs 250/-", "chai - 250", "chai-250", "chai: 250",
    "chai=250", "chai, 250", "250, chai", "250chai", "chai250", "chai 250.", "chai 250.00", "chai (250)", "chai for 250", "chai for ₹250",
    "chai of 250 rupees", "spent 250 on chai", "I paid 250 for chai", "chai INR 250", "inr250 chai", "250 INR chai", "chai 250 rupaye",
    "chai 250 only", "chai cost 250", "chai was 250", "chai 250 today", "today chai 250 rupees", "Spent ₹250 on chai.",
  ])
    assert.deepEqual(read(text), { amountPaise: 25000, description: "Chai", category: "food", spentOn: TODAY }, text);
});

test("quick add finds the price among other numbers and keeps the rest in the note", () => {
  for (const [text, paise, note] of [
    ["2 coffees 180", 18000, "2 coffees"],
    ["7up 40", 4000, "7up"],
    ["bus 42 ticket 30 rs", 3000, "Bus 42 ticket"],
    ["iPhone 15 cover 499", 49900, "iPhone 15 cover"],
    ["Recharge 9876543210 for 299", 29900, "Recharge 9876543210"],
    ["rent 12k", 1200000, "Rent"],
    ["rent 1,20,000", 12000000, "Rent"],
    ["petrol 1.5k", 150000, "Petrol"],
    ["Spent 1,250.50 on dinner at Dominos", 125050, "Dinner at Dominos"],
    ["tea 0.29", 29, "Tea"],
    ["chai", null, "Chai"],
    ["250", 25000, ""],
    ["", null, ""],
    ["rent 99999999k", null, "Rent"],
  ] as const) {
    const got = read(text);
    assert.deepEqual([got.amountPaise, got.description], [paise, note], text);
  }
});

test("quick add reads the day", () => {
  for (const [text, date] of [
    ["1200 groceries yesterday", "2026-12-21"],
    ["movie 640 day before yesterday", "2026-12-20"],
    ["300 medicine on Monday", "2026-12-21"],
    ["last friday dinner 900", "2026-12-18"],
    ["tuesday lunch 90", "2026-12-15"],
  ]) {
    const got = read(text);
    assert.equal(got.spentOn, date, text);
    assert.doesNotMatch(got.description, /day/i, text);
  }
});

test("quick add picks the category: last time's, then its name, then common words, then Other", () => {
  assert.equal(read("petrol 500").category, "transport");
  assert.equal(read("gift for mom 2000").category, "other");
  assert.equal(read("petrol 500", [["petrol", "travel"]]).category, "travel");
  assert.equal(read("constructor 500").category, "other");

  const pets: Category = { id: "pets-id", label: "Pet care", emoji: "🐶", budgetPaise: null, state: "active" };
  assert.equal(read("pet care 300", [], [...list, pets]).category, "pets-id");
  // Nothing that can't be chosen any more.
  const noFood = list.map((c) => (c.id === "food" ? { ...c, state: "removed" as const } : c));
  assert.equal(read("chai 20", [["chai", "food"]], noFood).category, "other");
});
