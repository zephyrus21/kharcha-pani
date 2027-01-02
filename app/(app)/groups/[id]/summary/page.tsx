import Link from "next/link";
import { notFound } from "next/navigation";
import { CopyButton } from "@/components/copy-button";
import { totalsBy } from "@/lib/balances";
import { findCategory } from "@/lib/categories";
import { getGroup, getGroupLedger } from "@/lib/groups";
import { whatsappUrl } from "@/lib/invite";
import { formatPaise } from "@/lib/money";
import { requireUser } from "@/lib/session";
import { summaryDates, summaryText } from "@/lib/summary";
import { getCategories } from "@/lib/user-categories";

// Everyone is called by name, me included, so the page reads the same as the message it sends.
export default async function GroupSummaryPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const [group, ledger, categories] = await Promise.all([
    getGroup(user.id, id),
    getGroupLedger(user.id, id),
    getCategories(user.id),
  ]);
  if (!group || !ledger || ledger.items.length === 0) notFound();

  const nameOf = (userId: string) => ledger.names[userId] ?? "Member";
  const spent = ledger.items.map((item) => ({
    paise: item.amountPaise,
    paidBy: item.paidBy,
    category: findCategory(categories, item.category),
  }));
  const paid = totalsBy(spent, (row) => row.paidBy);
  const paidPaise = (userId: string) => paid.find((row) => row.key === userId)?.paise ?? 0;
  const people = [...new Set([...paid.map((row) => row.key), ...Object.keys(ledger.shares)])];
  const summary = {
    name: group.name,
    from: ledger.items[ledger.items.length - 1].spentOn,
    to: ledger.items[0].spentOn,
    count: ledger.items.length,
    totalPaise: spent.reduce((sum, row) => sum + row.paise, 0),
    people: people.map((userId) => ({
      name: nameOf(userId),
      paidPaise: paidPaise(userId),
      sharePaise: ledger.shares[userId] ?? 0,
    })),
    // By name, as on the group's page.
    categories: totalsBy(spent, (row) => row.category.label.toLowerCase()).map(({ key, paise }) => {
      const { label, emoji } = spent.find((row) => row.category.label.toLowerCase() === key)!.category;
      return { label, emoji, paise };
    }),
    paidBackPaise: ledger.settlements.reduce((sum, payment) => sum + payment.amountPaise, 0),
    debts: ledger.debts.map((d) => ({ from: nameOf(d.from), to: nameOf(d.to), paise: d.paise })),
  };
  const text = summaryText(summary);

  return (
    <main className="page flex flex-1 flex-col gap-4 px-5 pb-28">
      <header className="flex items-center gap-2 px-1">
        <Link href={`/groups/${id}`} className="flex min-h-11 items-center pr-3 text-base font-semibold text-ink">
          ← Back
        </Link>
        <h1 className="text-xl font-bold">Summary</h1>
      </header>

      <section aria-label="Total" className="glass bal">
        <p className="break-words">{summary.name}</p>
        <b className="text-[34px] leading-tight tabular-nums">{formatPaise(summary.totalPaise)}</b>
        <p className="note">
          {summaryDates(summary)}, {summary.count} {summary.count === 1 ? "expense" : "expenses"}
        </p>
      </section>

      <Card title="Who owes whom">
        {summary.debts.length === 0 && <li>All settled up</li>}
        {summary.debts.map((d, i) => (
          <Line key={i} label={`${d.from} owes ${d.to}`} paise={d.paise} />
        ))}
        {summary.paidBackPaise > 0 && (
          <li className="note">{formatPaise(summary.paidBackPaise)} already paid back</li>
        )}
      </Card>

      <Card title="Who paid">
        {summary.people.map((p, i) => (
          <Line key={i} label={p.name} paise={p.paidPaise} note={`Their share is ${formatPaise(p.sharePaise)}`} />
        ))}
      </Card>

      <Card title="What it was spent on">
        {summary.categories.map((c) => (
          <Line key={c.label} label={`${c.emoji} ${c.label}`} paise={c.paise} />
        ))}
      </Card>

      <a href={whatsappUrl(text)} target="_blank" rel="noopener noreferrer" className="btn">
        Share on WhatsApp
      </a>
      <CopyButton text={text} what="summary" quiet />
    </main>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="glass flex flex-col gap-3 rounded-[30px] p-5">
      <h2 className="text-[17px] font-semibold">{title}</h2>
      <ul className="flex flex-col gap-3">{children}</ul>
    </section>
  );
}

function Line({ label, paise, note }: { label: string; paise: number; note?: string }) {
  return (
    <li className="flex items-start justify-between gap-3">
      <span className="min-w-0 break-words">
        {label}
        {note && <span className="note block">{note}</span>}
      </span>
      <b className="shrink-0 tabular-nums">{formatPaise(paise)}</b>
    </li>
  );
}
