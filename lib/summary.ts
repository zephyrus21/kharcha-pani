import { fullDate } from "./dates.ts";
import { formatPaise } from "./money.ts";

export type Summary = {
  name: string;
  // The expenses are one month's, but what people owe is from all of them.
  oneMonth?: boolean;
  from: string;
  to: string;
  count: number;
  totalPaise: number;
  people: { name: string; paidPaise: number; sharePaise: number }[];
  categories: { label: string; emoji: string; paise: number }[];
  paidBackPaise: number;
  debts: { from: string; to: string; paise: number }[];
};

export function summaryDates({ from, to }: Pick<Summary, "from" | "to">): string {
  return from === to ? fullDate(from) : `${fullDate(from)} to ${fullDate(to)}`;
}

// For WhatsApp, where *stars* make bold text.
export function summaryText(s: Summary): string {
  return [
    `*${s.name}*`,
    summaryDates(s),
    `Total ${formatPaise(s.totalPaise)}, ${s.count} ${s.count === 1 ? "expense" : "expenses"}`,
    "",
    "*Who paid*",
    ...s.people.map((p) => `${p.name} paid ${formatPaise(p.paidPaise)}, share ${formatPaise(p.sharePaise)}`),
    "",
    "*Spent on*",
    ...s.categories.map((c) => `${c.emoji} ${c.label} ${formatPaise(c.paise)}`),
    "",
    s.oneMonth ? "*Who owes whom, all months together*" : "*Who owes whom*",
    ...(s.debts.length > 0
      ? s.debts.map((d) => `${d.from} owes ${d.to} ${formatPaise(d.paise)}`)
      : ["All settled up"]),
    ...(s.paidBackPaise > 0 ? [`(${formatPaise(s.paidBackPaise)} already paid back)`] : []),
  ].join("\n");
}
