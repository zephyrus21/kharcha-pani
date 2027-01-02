"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { todayIST } from "@/lib/dates";
import { addGuest, joinGroup, createGroup, leaveGroup, removeMember, setHidden, setInvite } from "@/lib/groups";
import { parseGroupName } from "@/lib/invite";
import { requireUser } from "@/lib/session";

export async function createGroupAction(
  _prev: { error?: string },
  form: FormData,
): Promise<{ error?: string }> {
  const user = await requireUser();
  const parsed = parseGroupName(form.get("name"));
  if (!parsed.ok) return { error: parsed.error };

  const id = await createGroup(user.id, parsed.value);
  revalidatePath("/groups");
  redirect(`/groups/${id}`);
}

export async function setInviteAction(
  groupId: string,
  action: "regenerate" | "revoke",
): Promise<void> {
  const user = await requireUser();
  await setInvite(user.id, groupId, action);
  revalidatePath(`/groups/${groupId}/settings`);
}

export async function addGuestAction(
  groupId: string,
  _prev: { error?: string; name?: string },
  form: FormData,
): Promise<{ error?: string; name?: string }> {
  const user = await requireUser();
  const parsed = parseGroupName(form.get("name"), "Name");
  const error = parsed.ok ? await addGuest(user.id, groupId, parsed.value) : parsed.error;
  if (error) return { error, name: String(form.get("name") ?? "") };
  revalidatePath(`/groups/${groupId}/settings`);
  return {};
}

// When it is refused, the refreshed page shows why: the person's balance.
export async function removeMemberAction(groupId: string, memberId: string): Promise<void> {
  const user = await requireUser();
  await removeMember(user.id, groupId, memberId, todayIST());
  revalidatePath(`/groups/${groupId}/settings`);
}

// When it is refused, the refreshed page shows my balance.
export async function leaveGroupAction(groupId: string): Promise<void> {
  const user = await requireUser();
  const left = await leaveGroup(user.id, groupId, todayIST());
  if (!left) return revalidatePath(`/groups/${groupId}/settings`);
  revalidatePath("/groups");
  redirect("/groups");
}

export async function setHiddenAction(groupId: string, hidden: boolean): Promise<void> {
  const user = await requireUser();
  await setHidden(user.id, groupId, hidden);
  revalidatePath("/groups");
  redirect("/groups");
}

export async function joinGroupAction(token: string, guestId?: string): Promise<void> {
  const user = await requireUser(`/join/${token}`);
  const groupId = await joinGroup(user.id, token, guestId);
  // The refreshed page shows what changed: the link was turned off, or someone else took that name.
  if (!groupId) redirect(`/join/${encodeURIComponent(token)}`);
  revalidatePath("/groups");
  redirect(`/groups/${groupId}`);
}
