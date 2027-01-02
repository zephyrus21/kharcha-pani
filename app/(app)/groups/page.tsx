import Link from "next/link";
import type { CSSProperties } from "react";
import { Amount } from "@/components/amount";
import { listGroups, memberLabel } from "@/lib/groups";
import { formatPaise } from "@/lib/money";
import { requireUser } from "@/lib/session";

const FILTERS = [
  { id: "all", label: "Overall", href: "/groups" },
  { id: "owe", label: "I owe", href: "/groups?show=owe" },
  { id: "owed", label: "Owes me", href: "/groups?show=owed" },
] as const;

type Group = Awaited<ReturnType<typeof listGroups>>[number];

function GroupRow({ group: g }: { group: Group }) {
  return (
    <Link href={`/groups/${g.id}`} className="row">
      <span aria-hidden="true" className="icon">
        {g.kind === "trip" ? "🧳" : g.kind === "home" ? "🏠" : [...g.name][0].toUpperCase()}
      </span>
      <span className="min-w-0">
        <span className="block truncate">{g.name}</span>
        <small>
          {memberLabel(g.memberCount)}
          {g.closed && ", closed"}
        </small>
      </span>
      {g.netPaise === 0 ? (
        <small>settled</small>
      ) : (
        <span className={`text-right ${g.netPaise < 0 ? "text-owe" : "text-owed"}`}>
          <span className="block text-[14.5px] font-medium">{g.netPaise < 0 ? "you owe" : "owes you"}</span>{" "}
          <b>{formatPaise(Math.abs(g.netPaise))}</b>
        </span>
      )}
    </Link>
  );
}

export default async function GroupsPage({
  searchParams,
}: {
  searchParams: Promise<{ show?: string | string[] }>;
}) {
  const user = await requireUser();
  const { show } = await searchParams;
  const filter = show === "owe" || show === "owed" ? show : "all";
  const groups = await listGroups(user.id);
  // A hidden group comes back by itself while there is money between me and the others.
  const isHidden = (g: Group) => g.hidden && g.netPaise === 0;
  // So does a closed trip, until everyone is settled with me.
  const isOver = (g: Group) => g.closed && g.netPaise === 0 && !g.hidden;
  const folded = [
    { title: "Closed trips", groups: groups.filter(isOver) },
    { title: "Hidden groups", groups: groups.filter(isHidden) },
  ].filter((fold) => filter === "all" && fold.groups.length > 0);
  const visible = groups.filter((g) => !isHidden(g) && !isOver(g)).filter((g) =>
    filter === "owe" ? g.netPaise < 0 : filter === "owed" ? g.netPaise > 0 : true,
  );
  const total = visible.reduce((acc, g) => acc + g.netPaise, 0);

  const heavy =
    filter === "all"
      ? total > 0
        ? { label: "You are owed", amount: total, tone: "text-owed" }
        : total < 0
          ? { label: "You owe", amount: -total, tone: "text-owe" }
          : { label: "All settled up", amount: 0, tone: "" }
      : filter === "owe"
        ? { label: "You owe", amount: -total, tone: "text-owe" }
        : { label: "Owes you", amount: total, tone: "text-owed" };
  const settled = filter === "all" && heavy.amount === 0;

  return (
    <main className="page flex flex-1 flex-col gap-4 px-5 pt-2 pb-30">
      <h1 className="sr-only">Groups</h1>

      {groups.length === 0 ? (
        <div className="glass flex flex-col items-start gap-4 rounded-[34px] p-6">
          <p className="text-base text-muted">No groups yet</p>
          <Link href="/groups/new" className="btn">
            New group
          </Link>
        </div>
      ) : (
        <>
          <section aria-label="Balance" className="glass bal">
            {settled ? (
              <p className="pop my-auto text-[34px] font-bold">{heavy.label}</p>
            ) : (
              <>
                <p>{heavy.label}</p>
                <Amount paise={heavy.amount} className={heavy.tone} />
              </>
            )}
          </section>

          <nav
            aria-label="Filter"
            className="segments glass"
            style={{ "--n": FILTERS.length, "--at": FILTERS.findIndex((f) => f.id === filter) } as CSSProperties}
          >
            {FILTERS.map((f) => (
              <Link
                key={f.id}
                href={f.href}
                aria-current={f.id === filter ? "page" : undefined}
              >
                {f.label}
              </Link>
            ))}
          </nav>

          <section aria-label="Your groups">
            {visible.length === 0 ? (
              <p className="px-1 py-3 text-base">No groups here</p>
            ) : (
              <div className="glass pane flex flex-col">
                {visible.map((g) => (
                  <GroupRow key={g.id} group={g} />
                ))}
              </div>
            )}
          </section>
          {folded.map((fold) => (
            <details key={fold.title}>
              <summary className="min-h-11 cursor-pointer content-center px-1 font-semibold">
                {fold.title} ({fold.groups.length})
              </summary>
              <div className="glass pane mt-1 flex flex-col">
                {fold.groups.map((g) => (
                  <GroupRow key={g.id} group={g} />
                ))}
              </div>
            </details>
          ))}
          <Link href="/groups/new" className="btn">
            New group
          </Link>
        </>
      )}
    </main>
  );
}
