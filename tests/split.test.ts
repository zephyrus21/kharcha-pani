import { test } from "node:test";
import assert from "node:assert/strict";
import { allocate, computeSplits } from "../lib/split.ts";

// Small seeded PRNG so the random cases are the same on every run.
function mulberry32(seed: number) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function permutations<T>(items: T[]): T[][] {
  if (items.length <= 1) return [items];
  return items.flatMap((item, i) =>
    permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]),
  );
}

const shares = (result: { userId: string; sharePaise: number }[]) =>
  result.map((r) => [r.userId, r.sharePaise]);

test("allocate splits 100.00 three equal ways as 33.34, 33.33, 33.33 in every input order", () => {
  const members = [
    { userId: "a", weight: 1 },
    { userId: "b", weight: 1 },
    { userId: "c", weight: 1 },
  ];
  for (const order of permutations(members)) {
    assert.deepEqual(shares(allocate(10000, order)), [
      ["a", 3334],
      ["b", 3333],
      ["c", 3333],
    ]);
  }
});

test("allocate gives a single paisa to the first member when there is one paisa", () => {
  const members = [
    { userId: "a", weight: 1 },
    { userId: "b", weight: 1 },
    { userId: "c", weight: 1 },
  ];
  assert.deepEqual(shares(allocate(1, members)), [
    ["a", 1],
    ["b", 0],
    ["c", 0],
  ]);
});

test("allocate uses basis-point weights: 33.33/33.33/33.34 of 1.00 gives 33, 33, 34", () => {
  const weights = [
    { userId: "a", weight: 3333 },
    { userId: "b", weight: 3333 },
    { userId: "c", weight: 3334 },
  ];
  assert.deepEqual(shares(allocate(100, weights)), [
    ["a", 33],
    ["b", 33],
    ["c", 34],
  ]);
});

test("allocate shares always add up to the total, are never negative and are within one paisa of the floor", () => {
  const rand = mulberry32(20261231);
  for (let i = 0; i < 500; i++) {
    const count = 1 + Math.floor(rand() * 12);
    const total = 1 + Math.floor(rand() * 9999999999);
    const weights = Array.from({ length: count }, (_, j) => ({
      userId: `user-${String(j).padStart(2, "0")}`,
      weight: 1 + Math.floor(rand() * 1000),
    }));
    const sum = weights.reduce((acc, w) => acc + w.weight, 0);
    const result = allocate(total, weights);

    assert.equal(result.reduce((acc, r) => acc + r.sharePaise, 0), total, `case ${i} total`);
    for (const r of result) {
      const weight = weights.find((w) => w.userId === r.userId)?.weight ?? -1;
      const floor = Math.floor((total * weight) / sum);
      assert.ok(r.sharePaise >= 0, `case ${i} negative share`);
      assert.ok(r.sharePaise - floor === 0 || r.sharePaise - floor === 1, `case ${i} ${r.userId}`);
    }
  }
});

test("computeSplits equal divides the total and ignores the value", () => {
  const result = computeSplits("equal", 10000, [
    { userId: "a", value: 0 },
    { userId: "b", value: 999 },
    { userId: "c", value: 5 },
  ]);
  assert.deepEqual(result, {
    ok: true,
    splits: [
      { userId: "a", sharePaise: 3334, percentBp: null },
      { userId: "b", sharePaise: 3333, percentBp: null },
      { userId: "c", sharePaise: 3333, percentBp: null },
    ],
  });
});

test("computeSplits exact keeps the typed amounts", () => {
  const result = computeSplits("exact", 10000, [
    { userId: "b", value: 7000 },
    { userId: "a", value: 3000 },
  ]);
  assert.deepEqual(result, {
    ok: true,
    splits: [
      { userId: "a", sharePaise: 3000, percentBp: null },
      { userId: "b", sharePaise: 7000, percentBp: null },
    ],
  });
});

test("computeSplits percent keeps basis points and spreads the paise", () => {
  const result = computeSplits("percent", 10000, [
    { userId: "a", value: 3333 },
    { userId: "b", value: 3333 },
    { userId: "c", value: 3334 },
  ]);
  assert.deepEqual(result, {
    ok: true,
    splits: [
      { userId: "a", sharePaise: 3333, percentBp: 3333 },
      { userId: "b", sharePaise: 3333, percentBp: 3333 },
      { userId: "c", sharePaise: 3334, percentBp: 3334 },
    ],
  });
});

test("computeSplits reports an exact mismatch in rupees", () => {
  assert.deepEqual(
    computeSplits("exact", 10000, [
      { userId: "a", value: 4000 },
      { userId: "b", value: 5000 },
    ]),
    { ok: false, error: "Amounts add up to ₹90, not ₹100." },
  );
});

test("computeSplits reports a percent mismatch with up to two decimals and no trailing zeros", () => {
  assert.deepEqual(
    computeSplits("percent", 10000, [
      { userId: "a", value: 4500 },
      { userId: "b", value: 4500 },
    ]),
    { ok: false, error: "Percentages add up to 90%, not 100%." },
  );
  assert.deepEqual(computeSplits("percent", 10000, [{ userId: "a", value: 9050 }]), {
    ok: false,
    error: "Percentages add up to 90.5%, not 100%.",
  });
  assert.deepEqual(computeSplits("percent", 10000, [{ userId: "a", value: 9999 }]), {
    ok: false,
    error: "Percentages add up to 99.99%, not 100%.",
  });
});

test("computeSplits asks to choose members when there are none or one repeats", () => {
  const expected = { ok: false, error: "Choose who to split with." };
  assert.deepEqual(computeSplits("equal", 10000, []), expected);
  assert.deepEqual(
    computeSplits("equal", 10000, [
      { userId: "a", value: 0 },
      { userId: "a", value: 0 },
    ]),
    expected,
  );
});

test("computeSplits rejects negative, fractional and unknown-type values", () => {
  const expected = { ok: false, error: "Check the split values." };
  assert.deepEqual(
    computeSplits("exact", 10000, [
      { userId: "a", value: -1 },
      { userId: "b", value: 10001 },
    ]),
    expected,
  );
  assert.deepEqual(
    computeSplits("percent", 10000, [
      { userId: "a", value: 5000.5 },
      { userId: "b", value: 4999.5 },
    ]),
    expected,
  );
  assert.deepEqual(computeSplits("bogus" as never, 10000, [{ userId: "a", value: 0 }]), expected);
});
