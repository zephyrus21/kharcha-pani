import Link from "next/link";
import { notFound } from "next/navigation";
import { Amount } from "@/components/amount";
import { GroupSpending } from "@/components/group-spending";
import { totalsBy } from "@/lib/balances";
import { findCategory } from "@/lib/categories";
import { dayLabel } from "@/lib/dates";
import { getGroup, getGroupLedger, memberLabel } from "@/lib/groups";
import { reminderMessage, reminderUrl, whatsappUrl } from "@/lib/invite";
import { formatPaise } from "@/lib/money";
import { requestOrigin } from "@/lib/origin";
import { requireUser } from "@/lib/session";
import { getCategories } from "@/lib/user-categories";
import { isUuid } from "@/lib/uuid";
import { removeSettlement } from "@/app/actions/settlements";
import { ActionForm } from "@/components/action-form";

export default async function GroupPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // A logged-out friend who opens a group link is sent back here after signing in.
  const user = await requireUser(isUuid(id) ? `/groups/${id}` : undefined);
  const [group, ledger, categories] = await Promise.all([
    getGroup(user.id, id),
    getGroupLedger(user.id, id),
    getCategories(user.id),
  ]);
  if (!group || !ledger) notFound();

  const nameOf = (userId: string) => {
    if (userId === user.id) return "You";
    return ledger.names[userId] ?? "Member";
  };
  const isMember = (userId: string) => group.members.some((m) => m.id === userId);
  const myNet = ledger.net.find((n) => n.userId === user.id)?.paise ?? 0;
  const isGuest = (userId: string) => group.members.some((m) => m.id === userId && m.guest);
  const origin = await requestOrigin();

  const spent = ledger.items.map((item) => ({
    paise: item.amountPaise,
    paidBy: item.paidBy,
    category: findCategory(categories, item.category),
  }));
  // By name, because two people can each have made a category called the same.
  const nameKey = (row: (typeof spent)[number]) => row.category.label.toLowerCase();

  // Expenses and payments share one list, newest date first, then newest created first.
  type Entry =
    | { kind: "expense"; date: string; createdAt: Date; item: (typeof ledger.items)[number] }
    | { kind: "payment"; date: string; createdAt: Date; payment: (typeof ledger.settlements)[number] };
  const entries: Entry[] = [
    ...ledger.items.map((item): Entry => ({ kind: "expense", date: item.spentOn, createdAt: item.createdAt, item })),
    ...ledger.settlements.map(
      (payment): Entry => ({ kind: "payment", date: payment.settledOn, createdAt: payment.createdAt, payment }),
    ),
  ].sort((x, y) => y.date.localeCompare(x.date) || y.createdAt.getTime() - x.createdAt.getTime());
  const dated: { date: string; rows: Entry[] }[] = [];
  for (const entry of entries) {
    const last = dated[dated.length - 1];
    if (last && last.date === entry.date) last.rows.push(entry);
    else dated.push({ date: entry.date, rows: [entry] });
  }

  return (
    <main className="page flex flex-1 flex-col gap-4 px-5 pt-2 pb-30">
      <header className="grid grid-cols-[2.75rem_1fr_2.75rem] items-center">
        <Link
          href="/groups"
          aria-label="Back to groups"
          className="press flex size-11 items-center justify-center rounded-full text-ink"
        >
          <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </Link>
        <h1 className="title truncate">{group.name}</h1>
        <Link
          href={`/groups/${id}/settings`}
          aria-label="Group settings"
          className="press flex size-11 items-center justify-center rounded-full text-ink"
        >
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
          </svg>
        </Link>
      </header>

      <section aria-label="Balance" className="glass bal">
        {myNet === 0 ? (
          <p className="pop my-auto text-[34px] font-bold">All settled up</p>
        ) : (
          <>
            <p>{myNet > 0 ? "You are owed" : "You owe"}</p>
            <Amount paise={Math.abs(myNet)} className={myNet > 0 ? "text-owed" : "text-owe"} />
          </>
        )}
        <p className="note">{memberLabel(group.members.length)}</p>
      </section>

      {group.closed && (
        <p className="px-1 text-muted">This trip is closed. Its expenses can&apos;t change, but you can still settle up.</p>
      )}

      {group.members.length === 1 && (
        <Link href={`/groups/${id}/settings`} className="btn">
          Add people
        </Link>
      )}

      {ledger.debts.length > 0 && (
        <section aria-labelledby="balances-heading">
          <h2 id="balances-heading" className="sr-only">
            Balances
          </h2>
          <ul className="glass pane flex flex-col">
            {ledger.debts.map((d) => {
              const text =
                d.from === user.id
                  ? `You owe ${nameOf(d.to)}`
                  : d.to === user.id
                    ? `${nameOf(d.from)} owes you`
                    : `${nameOf(d.from)} owes ${nameOf(d.to)}`;
              const involvesMe = d.from === user.id || d.to === user.id;
              const reminder =
                d.to === user.id
                  ? whatsappUrl(
                      reminderMessage({
                        name: nameOf(d.from),
                        paise: d.paise,
                        groupName: group.name,
                        url: reminderUrl(origin, id, isGuest(d.from), group.inviteToken),
                      }),
                    )
                  : null;
              return (
                <li key={`${d.from}-${d.to}`} className="debt">
                  <p className="min-w-0 flex-1 break-words">
                    {text} <b className="block">{formatPaise(d.paise)}</b>
                  </p>
                  {reminder && (
                    <a
                      href={reminder}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Remind ${nameOf(d.from)} on WhatsApp`}
                      className="press flex size-[46px] shrink-0 items-center justify-center rounded-full bg-chip"
                    >
                      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.6L3 21l1.9-5.6A8.5 8.5 0 1 1 21 11.5zM8.5 10h7M8.5 13.5h4.5" />
                      </svg>
                    </a>
                  )}
                  <Link
                    href={`/groups/${id}/settle?from=${d.from}&to=${d.to}`}
                    scroll={false}
                    className={`btn btn-small shrink-0 ${involvesMe ? "" : "btn-quiet"}`}
                  >
                    Settle
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {spent.length > 0 && (
        <GroupSpending
          totalPaise={spent.reduce((sum, row) => sum + row.paise, 0)}
          paid={totalsBy(spent, (row) => row.paidBy).map((row) => ({ ...row, label: nameOf(row.key) }))}
          spentOn={totalsBy(spent, nameKey).map((row) => {
            const { label, emoji } = spent.find((s) => nameKey(s) === row.key)!.category;
            return { ...row, label, emoji };
          })}
        />
      )}
      {spent.length > 0 && (
        <Link href={`/groups/${id}/summary`} className="btn btn-quiet">
          Share a summary
        </Link>
      )}

      <section aria-labelledby="activity-heading" className="flex flex-col gap-3 pt-1">
        <div className="flex items-center justify-between">
          <h2 id="activity-heading" className="day">
            Activity
          </h2>
          <Link href={`/groups/${id}/changes`} className="flex min-h-11 items-center px-1 font-semibold">
            Changes
          </Link>
        </div>
        {entries.length === 0 ? (
          <p className="px-1 py-3 text-base">Nothing here yet</p>
        ) : (
          dated.map((day) => (
            <div key={day.date} className="flex flex-col gap-2">
              <h3 className="note px-1">{dayLabel(day.date)}</h3>
              <div className="glass pane flex flex-col">
                {day.rows.map((entry) => {
                  if (entry.kind === "payment") {
                    const { payment } = entry;
                    return (
                      <div key={payment.id}>
                        <div className="row">
                          <span aria-hidden="true" className="icon">
                            ₹
                          </span>
                          <span className="min-w-0 break-words">
                            {`${nameOf(payment.fromUser)} paid ${payment.toUser === user.id ? "you" : nameOf(payment.toUser)}`}
                          </span>
                          <span className="text-right">
                            <b>{formatPaise(payment.amountPaise)}</b> <small>payment</small>
                          </span>
                        </div>
                        {isMember(payment.fromUser) && isMember(payment.toUser) && (
                          <ActionForm
                            action={removeSettlement.bind(null, payment.id)}
                            label="Delete"
                            confirmMessage="Delete this payment? Balances will change back."
                            className="flex min-h-11 items-center self-start text-sm font-semibold text-owe"
                          />
                        )}
                      </div>
                    );
                  }
                  const item = entry.item;
                  const c = findCategory(categories, item.category);
                  const net = (item.paidBy === user.id ? item.amountPaise : 0) - item.mySharePaise;
                  const status =
                    net > 0
                      ? { label: "you lent", amount: net, tone: "text-owed" }
                      : net < 0
                        ? { label: "you owe", amount: -net, tone: "text-owe" }
                        : {
                            label: item.mySharePaise > 0 ? "only you" : "not involved",
                            amount: item.amountPaise,
                            tone: "text-muted",
                          };
                  return (
                    <Link key={item.id} href={`/expenses/${item.id}`} className="row pour">
                      <span aria-hidden="true" className="icon">
                        {c.emoji}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate">{item.description || c.label}</span>
                        <small className="truncate">
                          {nameOf(item.paidBy)} paid {formatPaise(item.amountPaise)}
                        </small>
                        {(item.comments > 0 || item.edited) && (
                          <small className="truncate">
                            {[
                              item.comments > 0 && `${item.comments} ${item.comments === 1 ? "comment" : "comments"}`,
                              item.edited && "edited",
                            ]
                              .filter(Boolean)
                              .join(", ")}
                          </small>
                        )}
                      </span>
                      <span className="text-right">
                        <b>{formatPaise(status.amount)}</b>{" "}
                        <span className={`block text-[14.5px] font-medium ${status.tone}`}>{status.label}</span>
                      </span>
                    </Link>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </section>
    </main>
  );
}
