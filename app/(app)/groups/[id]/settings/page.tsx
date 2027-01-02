import Link from "next/link";
import { notFound } from "next/navigation";
import { leaveGroupAction, removeMemberAction, setClosedAction, setHiddenAction, setInviteAction } from "@/app/actions/groups";
import { ActionForm } from "@/components/action-form";
import { Avatar } from "@/components/avatar";
import { CopyButton } from "@/components/copy-button";
import { GroupKind } from "@/components/group-kind";
import { GuestForm } from "@/components/guest-form";
import { recurringEnabled } from "@/lib/flags";
import { getGroup, getGroupLedger } from "@/lib/groups";
import { formatPaise } from "@/lib/money";
import { requestOrigin } from "@/lib/origin";
import { inviteMessage, whatsappUrl } from "@/lib/invite";
import { requireUser } from "@/lib/session";

const secondaryClass =
  "btn btn-quiet";
const primaryClass =
  "btn";
const dangerClass =
  "flex min-h-11 w-full items-center justify-center text-base font-semibold text-owe";

export default async function GroupSettingsPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const [group, ledger] = await Promise.all([getGroup(user.id, id), getGroupLedger(user.id, id)]);
  if (!group || !ledger) notFound();
  const isCreator = group.createdBy === user.id;
  const netOf = (userId: string) => ledger.net.find((n) => n.userId === userId)?.paise ?? 0;

  const myNet = netOf(user.id);
  // Members are listed by when they joined, so this is who takes over from a creator who leaves.
  const heir = group.members.find((m) => m.id !== user.id && !m.guest);

  let link: string | null = null;
  if (group.inviteToken) {
    link = `${await requestOrigin()}/join/${group.inviteToken}`;
  }

  return (
    <main className="page flex flex-1 flex-col gap-6 px-5 pb-28">
      <header className="flex items-center gap-2 px-1">
        <Link href={`/groups/${id}`} className="flex min-h-11 items-center pr-3 text-base font-semibold text-ink">
          ← Back
        </Link>
        <h1 className="text-xl font-bold">Group settings</h1>
      </header>

      <section aria-labelledby="invite-heading" className="glass flex flex-col gap-3 rounded-[34px] p-5">
        <h2 id="invite-heading" className="text-sm font-semibold text-muted">
          Invite link
        </h2>
        {link ? (
          <>
            <p className="rounded-[18px] bg-chip px-4 py-3 text-sm break-all text-ink select-all">{link}</p>
            <CopyButton text={link} />
            <a
              href={whatsappUrl(inviteMessage(group.name, link))}
              target="_blank"
              rel="noopener noreferrer"
              className={secondaryClass}
            >
              Share on WhatsApp
            </a>
            {isCreator && (
              <div className="flex flex-col">
                <ActionForm
                  action={setInviteAction.bind(null, id, "regenerate")}
                  label="New link"
                  confirmMessage="The old link will stop working. Make a new link?"
                  className={dangerClass}
                />
                <ActionForm
                  action={setInviteAction.bind(null, id, "revoke")}
                  label="Turn off link"
                  confirmMessage="The link will stop working right away. Turn it off?"
                  className={dangerClass}
                />
              </div>
            )}
          </>
        ) : isCreator ? (
          <ActionForm
            action={setInviteAction.bind(null, id, "regenerate")}
            label="Create link"
            className={primaryClass}
          />
        ) : (
          <p className="text-base text-muted">The invite link is off.</p>
        )}
      </section>

      {isCreator && (
        <section aria-label="Type" className="glass flex flex-col gap-3 rounded-[34px] p-5">
          {!group.closed && <GroupKind kind={group.kind} groupId={id} />}
          {group.kind === "trip" && (
            <ActionForm
              action={setClosedAction.bind(null, id, !group.closed)}
              label={group.closed ? "Open trip again" : "Close trip"}
              confirmMessage={
                group.closed
                  ? undefined
                  : `Close ${group.name}? Nobody can add, change or delete expenses until you open it again. You can all still settle up.`
              }
              className={secondaryClass}
            />
          )}
        </section>
      )}

      {recurringEnabled() && (
        <Link href={`/recurring?group=${id}`} className={secondaryClass}>
          Repeating expenses
        </Link>
      )}

      <section aria-labelledby="members-heading" className="flex flex-col gap-2">
        <h2 id="members-heading" className="px-1 text-sm font-semibold">
          Members
        </h2>
        <ul className="glass pane flex flex-col">
          {group.members.map((m) => (
            <li key={m.id} className="flex min-h-14 items-center gap-3 py-2">
              <Avatar name={m.name} image={m.image} size="sm" />
              <span className="min-w-0 flex-1">
                <b className="block truncate text-[15px]">{m.name}</b>
                {m.guest && <span className="note block">Not on the app</span>}
              </span>
              <span className="flex gap-2 text-sm text-muted">
                {m.id === user.id && <span>You</span>}
                {m.id === group.createdBy && <span>Creator</span>}
                {isCreator && m.id !== user.id && netOf(m.id) !== 0 && (
                  <span>{netOf(m.id) < 0 ? `Owes ${formatPaise(-netOf(m.id))}` : `Is owed ${formatPaise(netOf(m.id))}`}</span>
                )}
              </span>
              {isCreator && m.id !== user.id && netOf(m.id) === 0 && (
                <ActionForm
                  action={removeMemberAction.bind(null, id, m.id)}
                  label="Remove"
                  ariaLabel={`Remove ${m.name}`}
                  pendingLabel="Removing…"
                  confirmMessage={`Remove ${m.name} from ${group.name}? ${m.guest ? "" : "They will no longer see the group. "}Past expenses stay${group.inviteToken && !m.guest ? ", and the invite link will change" : ""}.`}
                  className="flex min-h-11 items-center px-2 text-[15px] font-semibold text-owe"
                />
              )}
            </li>
          ))}
        </ul>
        {isCreator && group.members.some((m) => m.id !== user.id && netOf(m.id) !== 0) && (
          <p className="px-1 text-sm text-muted">You can remove someone once they are settled up.</p>
        )}
        <GuestForm groupId={id} />
      </section>

      <section aria-label="Leave or hide" className="flex flex-col gap-3">
        {myNet !== 0 && (
          <p className="px-1 text-sm text-muted">
            {myNet < 0 ? `You owe ${formatPaise(-myNet)}` : `You are owed ${formatPaise(myNet)}`} here. You can leave
            {group.hidden ? "" : " or hide"} this group once you are settled up.
          </p>
        )}
        {(group.hidden || myNet === 0) && (
          <ActionForm
            action={setHiddenAction.bind(null, id, !group.hidden)}
            label={group.hidden ? "Show in my groups again" : "Hide from my groups"}
            className={secondaryClass}
          />
        )}
        {myNet === 0 && (
          <ActionForm
            action={leaveGroupAction.bind(null, id)}
            label="Leave group"
            pendingLabel="Leaving…"
            confirmMessage={`Leave ${group.name}? ${
              heir
                ? `You will no longer see it, and need the invite link to come back.${isCreator ? ` ${heir.name} will manage the group.` : ""}`
                : "Nobody else here is on the app, so nobody will be able to open it again."
            } Past expenses still count in your spending.`}
            className={dangerClass}
          />
        )}
      </section>
    </main>
  );
}
