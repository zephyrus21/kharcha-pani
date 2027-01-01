import { test } from "node:test";
import assert from "node:assert/strict";
import { netBalances, simplifyDebts, totalsBy } from "../lib/balances.ts";

function mulberry32(seed: number) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("netBalances subtracts owed from paid per user, sorted by user ID", () => {
  const net = netBalances(
    [
      { userId: "b", paise: 3000 },
      { userId: "a", paise: 1000 },
    ],
    [
      { userId: "a", paise: 1500 },
      { userId: "c", paise: 2500 },
    ],
  );
  assert.deepEqual(net, [
    { userId: "a", paise: -500 },
    { userId: "b", paise: 3000 },
    { userId: "c", paise: -2500 },
  ]);
});

test("netBalances handles a payer outside the split and leaves out users with no activity", () => {
  const net = netBalances([{ userId: "a", paise: 900 }], [{ userId: "b", paise: 300 }, { userId: "c", paise: 600 }]);
  assert.deepEqual(net, [
    { userId: "a", paise: 900 },
    { userId: "b", paise: -300 },
    { userId: "c", paise: -600 },
  ]);
  assert.deepEqual(netBalances([], []), []);
});

test("netBalances always sums to zero", () => {
  const net = netBalances(
    [
      { userId: "a", paise: 1234 },
      { userId: "b", paise: 99 },
    ],
    [
      { userId: "a", paise: 33 },
      { userId: "b", paise: 700 },
      { userId: "c", paise: 600 },
    ],
  );
  assert.equal(net.reduce((acc, n) => acc + n.paise, 0), 0);
});

test("simplifyDebts turns A owes B 100 and B owes C 100 into A pays C 100", () => {
  assert.deepEqual(
    simplifyDebts([
      { userId: "a", paise: -100 },
      { userId: "b", paise: 0 },
      { userId: "c", paise: 100 },
    ]),
    [{ from: "a", to: "c", paise: 100 }],
  );
});

test("simplifyDebts gives no payments when everyone is settled", () => {
  assert.deepEqual(
    simplifyDebts([
      { userId: "a", paise: 0 },
      { userId: "b", paise: 0 },
    ]),
    [],
  );
  assert.deepEqual(simplifyDebts([]), []);
});

test("simplifyDebts throws when the balances do not sum to zero", () => {
  assert.throws(() =>
    simplifyDebts([
      { userId: "a", paise: -100 },
      { userId: "b", paise: 50 },
    ]),
  );
});

test("simplifyDebts gives the same payments for any input order", () => {
  const net = [
    { userId: "a", paise: -700 },
    { userId: "b", paise: 300 },
    { userId: "c", paise: -200 },
    { userId: "d", paise: 700 },
    { userId: "e", paise: 0 },
    { userId: "f", paise: -100 },
  ];
  const expected = simplifyDebts(net);
  assert.deepEqual(simplifyDebts([...net].reverse()), expected);
  assert.deepEqual(simplifyDebts([net[3], net[5], net[0], net[4], net[2], net[1]]), expected);
});

test("simplifyDebts settles 200 seeded random cases in at most n-1 positive payments", () => {
  const rand = mulberry32(42);
  for (let i = 0; i < 200; i++) {
    const count = 2 + Math.floor(rand() * 7);
    const net = Array.from({ length: count - 1 }, (_, j) => ({
      userId: `user-${j}`,
      paise: Math.floor(rand() * 200001) - 100000,
    }));
    const last = -net.reduce((acc, n) => acc + n.paise, 0);
    net.push({ userId: `user-${count - 1}`, paise: last });

    const payments = simplifyDebts(net);
    assert.ok(payments.length <= count - 1, `case ${i} count`);
    const remaining = new Map(net.map((n) => [n.userId, n.paise]));
    for (const p of payments) {
      assert.ok(p.paise > 0, `case ${i} positive`);
      remaining.set(p.from, (remaining.get(p.from) ?? 0) + p.paise);
      remaining.set(p.to, (remaining.get(p.to) ?? 0) - p.paise);
    }
    for (const [userId, paise] of remaining) assert.equal(paise, 0, `case ${i} ${userId}`);
  }
});

test("totalsBy adds up each key, biggest first", () => {
  const rows = [
    { who: "a", paise: 100 },
    { who: "b", paise: 250 },
    { who: "a", paise: 200 },
    { who: "c", paise: 250 },
  ];
  assert.deepEqual(totalsBy(rows, (row) => row.who), [
    { key: "a", paise: 300 },
    { key: "b", paise: 250 },
    { key: "c", paise: 250 },
  ]);
  assert.deepEqual(totalsBy([], () => "a"), []);
});
