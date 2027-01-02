import { test } from "node:test";
import assert from "node:assert/strict";
import { summaryText } from "../lib/summary.ts";

const trip = {
  name: "Goa",
  from: "2026-12-18",
  to: "2026-12-21",
  count: 3,
  totalPaise: 1250050,
  people: [
    { name: "Asha", paidPaise: 1000000, sharePaise: 625025 },
    { name: "Ravi", paidPaise: 250050, sharePaise: 625025 },
  ],
  categories: [{ label: "Food", emoji: "🍔", paise: 1250050 }],
  paidBackPaise: 100000,
  debts: [{ from: "Ravi", to: "Asha", paise: 274975 }],
};

test("summaryText lists the total, who paid, what it was for and who owes whom", () => {
  assert.equal(
    summaryText(trip),
    `*Goa*
18 Dec 2026 to 21 Dec 2026
Total ₹12,500.50, 3 expenses

*Who paid*
Asha paid ₹10,000, share ₹6,250.25
Ravi paid ₹2,500.50, share ₹6,250.25

*Spent on*
🍔 Food ₹12,500.50

*Who owes whom*
Ravi owes Asha ₹2,749.75
(₹1,000 already paid back)`,
  );
});

test("a one-day trip that is settled has one date and says so", () => {
  const text = summaryText({ ...trip, to: trip.from, count: 1, debts: [], paidBackPaise: 0 });
  assert.match(text, /\n18 Dec 2026\nTotal ₹12,500\.50, 1 expense\n/);
  assert.match(text, /\*Who owes whom\*\nAll settled up$/);
});

test("a home's month says that the balances are for all months", () => {
  const text = summaryText({ ...trip, name: "Flat, December 2026", paidBackPaise: 0, oneMonth: true });
  assert.match(text, /\*Who owes whom, all months together\*\nRavi owes Asha/);
});
