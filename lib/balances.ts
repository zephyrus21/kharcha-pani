// Pure balance arithmetic. Positive net means the user is owed money.

function byUserId(a: { userId: string }, b: { userId: string }): number {
  return a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0;
}

export function netBalances(
  paid: { userId: string; paise: number }[],
  owed: { userId: string; paise: number }[],
): { userId: string; paise: number }[] {
  const net = new Map<string, number>();
  for (const p of paid) net.set(p.userId, (net.get(p.userId) ?? 0) + p.paise);
  for (const o of owed) net.set(o.userId, (net.get(o.userId) ?? 0) - o.paise);
  return [...net].map(([userId, paise]) => ({ userId, paise })).sort(byUserId);
}

// Greedy: the largest debtor pays the largest creditor, ties by user ID. Each payment settles
// at least one person, so there are at most n-1 payments.
export function simplifyDebts(
  net: { userId: string; paise: number }[],
): { from: string; to: string; paise: number }[] {
  if (net.reduce((acc, n) => acc + n.paise, 0) !== 0) throw new Error("Balances must sum to zero.");
  const debtors = net.filter((n) => n.paise < 0).map((n) => ({ userId: n.userId, paise: -n.paise }));
  const creditors = net.filter((n) => n.paise > 0).map((n) => ({ ...n }));
  const largestFirst = (a: { userId: string; paise: number }, b: { userId: string; paise: number }) =>
    b.paise - a.paise || byUserId(a, b);
  const payments: { from: string; to: string; paise: number }[] = [];
  for (;;) {
    debtors.sort(largestFirst);
    creditors.sort(largestFirst);
    const debtor = debtors[0];
    const creditor = creditors[0];
    if (!debtor || !creditor) break;
    const paise = Math.min(debtor.paise, creditor.paise);
    payments.push({ from: debtor.userId, to: creditor.userId, paise });
    debtor.paise -= paise;
    creditor.paise -= paise;
    if (debtor.paise === 0) debtors.shift();
    if (creditor.paise === 0) creditors.shift();
  }
  return payments;
}

// Adds up rows with the same key, biggest total first. Equal totals keep the order they came in.
export function totalsBy<T extends { paise: number }>(rows: T[], keyOf: (row: T) => string): { key: string; paise: number }[] {
  const totals = new Map<string, number>();
  for (const row of rows) totals.set(keyOf(row), (totals.get(keyOf(row)) ?? 0) + row.paise);
  return [...totals].map(([key, paise]) => ({ key, paise })).sort((a, b) => b.paise - a.paise);
}
