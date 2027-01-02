import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { joinGroupAction } from "@/app/actions/groups";
import { ActionForm } from "@/components/action-form";
import { getGroup, getInvite, guestsToClaim, memberLabel } from "@/lib/groups";
import { requireUser } from "@/lib/session";

// Generic title and noindex: the group name is only shown after sign-in.
export const metadata: Metadata = {
  title: "Join group",
  robots: { index: false, follow: false },
};

export default async function JoinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const user = await requireUser(`/join/${token}`);

  const invite = await getInvite(token);
  if (!invite)
    return (
      <main className="rise flex min-h-dvh flex-col items-center justify-center gap-6 px-5 pb-[env(safe-area-inset-bottom)] text-center">
        <div className="glass flex w-full max-w-sm flex-col items-center gap-6 rounded-[34px] p-6">
          <p className="text-base text-muted">
            This invite link isn&apos;t valid any more. Ask for a new one.
          </p>
          <Link
            href="/"
            className="btn"
          >
            Home
          </Link>
        </div>
      </main>
    );

  if (await getGroup(user.id, invite.groupId)) redirect(`/groups/${invite.groupId}`);
  const guests = await guestsToClaim(user.id, invite.groupId);

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 px-5 pb-[env(safe-area-inset-bottom)] text-center">
      <div className="glass rise flex w-full max-w-sm flex-col items-center gap-4 rounded-[34px] p-6">
        <p className="text-sm text-muted">You&apos;re invited to</p>
        <h1 className="text-3xl font-black text-ink">{invite.name}</h1>
        <p className="text-base text-muted">{memberLabel(invite.memberCount)}</p>
        {guests.length > 0 && (
          <section aria-labelledby="names-heading" className="flex w-full flex-col gap-2 pt-2">
            <h2 id="names-heading" className="font-semibold">
              Is one of these you?
            </h2>
            <p className="note pb-1">Their expenses and balance become yours.</p>
            {guests.map((guest) => (
              <ActionForm
                key={guest.id}
                action={joinGroupAction.bind(null, token, guest.id)}
                label={`I’m ${guest.name}`}
                pendingLabel="Joining…"
                confirmMessage={`Join as ${guest.name}? Their expenses and balance become yours, and this can't be undone.`}
                className="btn"
              />
            ))}
          </section>
        )}
        <div className="w-full pt-2">
          <ActionForm
            action={joinGroupAction.bind(null, token, undefined)}
            label={guests.length > 0 ? "I’m someone else" : "Join group"}
            pendingLabel="Joining…"
            className={`btn ${guests.length > 0 ? "btn-quiet" : ""}`}
          />
        </div>
      </div>
    </main>
  );
}
