import { test } from "node:test";
import assert from "node:assert/strict";
import {
  firstOccurrence,
  fullDate,
  isDate,
  isFrequency,
  monthRange,
  nextOccurrence,
  occurrence,
  parseMonth,
  shiftMonth,
  todayIST,
} from "../lib/dates.ts";

test("todayIST uses the Asia/Kolkata calendar day", () => {
  assert.equal(todayIST(new Date("2026-12-31T19:00:00Z")), "2027-01-01");
  assert.equal(todayIST(new Date("2026-12-31T18:00:00Z")), "2026-12-31");
});

test("isDate accepts real calendar dates only", () => {
  assert.equal(isDate("2026-02-28"), true);
  assert.equal(isDate("2026-02-30"), false);
  assert.equal(isDate("2026-13-01"), false);
  assert.equal(isDate("nope"), false);
});

test("parseMonth keeps valid months and falls back to the current IST month", () => {
  const now = new Date("2026-12-31T19:00:00Z");
  assert.equal(parseMonth("2026-13", now), "2027-01");
  assert.equal(parseMonth(undefined, now), "2027-01");
  assert.equal(parseMonth("2026-02"), "2026-02");
});

test("shiftMonth moves across year boundaries", () => {
  assert.equal(shiftMonth("2026-01", -1), "2025-12");
  assert.equal(shiftMonth("2026-12", 1), "2027-01");
});

test("monthRange returns an inclusive start and exclusive end", () => {
  assert.deepEqual(monthRange("2026-12"), { from: "2026-12-01", to: "2027-01-01" });
});

test("years Postgres or a typo could choke on are rejected", () => {
  const now = new Date("2026-12-31T00:00:00Z");
  assert.equal(parseMonth("0000-01", now), "2026-12");
  assert.equal(isDate("0000-01-01"), false);
  assert.equal(isDate("0206-01-01"), false);
});

test("isFrequency accepts only the three repeat options", () => {
  assert.equal(isFrequency("weekly"), true);
  assert.equal(isFrequency("monthly"), true);
  assert.equal(isFrequency("yearly"), true);
  assert.equal(isFrequency("daily"), false);
  assert.equal(isFrequency(undefined), false);
});

test("occurrence keeps a monthly rule on the 31st, clamped to short months, for 13 steps", () => {
  const fromJan2027 = Array.from({ length: 14 }, (_, n) => occurrence("2027-01-31", "monthly", n));
  assert.deepEqual(fromJan2027, [
    "2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30", "2027-05-31", "2027-06-30", "2027-07-31",
    "2027-08-31", "2027-09-30", "2027-10-31", "2027-11-30", "2027-12-31", "2028-01-31", "2028-02-29",
  ]);
  const fromJan2028 = Array.from({ length: 14 }, (_, n) => occurrence("2028-01-31", "monthly", n));
  assert.deepEqual(fromJan2028, [
    "2028-01-31", "2028-02-29", "2028-03-31", "2028-04-30", "2028-05-31", "2028-06-30", "2028-07-31",
    "2028-08-31", "2028-09-30", "2028-10-31", "2028-11-30", "2028-12-31", "2029-01-31", "2029-02-28",
  ]);
});

test("occurrence keeps a yearly rule from 29 Feb on 28 Feb except in leap years", () => {
  assert.deepEqual(
    Array.from({ length: 5 }, (_, n) => occurrence("2028-02-29", "yearly", n)),
    ["2028-02-29", "2029-02-28", "2030-02-28", "2031-02-28", "2032-02-29"],
  );
});

test("occurrence moves weekly rules across the year end", () => {
  assert.equal(occurrence("2026-12-28", "weekly", 1), "2027-01-04");
  assert.equal(occurrence("2026-12-28", "weekly", 2), "2027-01-11");
  assert.equal(occurrence("2026-12-28", "weekly", 52), "2027-12-27");
});

test("occurrence goes from 31 Dec to 31 Jan", () => {
  assert.equal(occurrence("2026-12-31", "monthly", 1), "2027-01-31");
});

test("firstOccurrence returns the start, an occurrence, or the next one after a gap", () => {
  assert.equal(firstOccurrence("2027-01-31", "monthly", "2026-12-01"), "2027-01-31");
  assert.equal(firstOccurrence("2027-01-31", "monthly", "2027-02-28"), "2027-02-28");
  assert.equal(firstOccurrence("2027-01-31", "monthly", "2027-02-01"), "2027-02-28");
  assert.equal(firstOccurrence("2027-01-31", "monthly", "2027-03-01"), "2027-03-31");
});

test("nextOccurrence is strictly after the given date", () => {
  assert.equal(nextOccurrence("2027-01-31", "monthly", "2026-12-01"), "2027-01-31");
  assert.equal(nextOccurrence("2027-01-31", "monthly", "2027-02-01"), "2027-02-28");
  assert.equal(nextOccurrence("2027-01-31", "monthly", "2027-02-28"), "2027-03-31");
});

test("fullDate writes a date as day, short month and year", () => {
  assert.equal(fullDate("2027-01-31"), "31 Jan 2027");
});
