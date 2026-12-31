import { notFound } from "next/navigation";
import { SettleForm } from "@/components/settle-form";
import { todayIST } from "@/lib/dates";
import { getGroup, getGroupLedger } from "@/lib/groups";
import { paiseToRupeeString } from "@/lib/money";
import { requireUser } from "@/lib/session";

type Query = string | string[] | undefined;

// Used by the full page and by the sheet that opens over the group.
export async function Settle({ id, from, to, sheet }: { id: string; from: Query; to: Query; sheet?: boolean }) {
  const user = await requireUser();
  const group = await getGroup(user.id, id);
  if (!group) notFound();
  const ledger = await getGroupLedger(user.id, id);
  if (!ledger) notFound();

  // Prefill: the pair in the URL if it is a current debt, else the first debt involving me, else the first debt.
  const wantFrom = typeof from === "string" ? from : "";
  const wantTo = typeof to === "string" ? to : "";
  const pick =
    ledger.debts.find((d) => d.from === wantFrom && d.to === wantTo) ??
    ledger.debts.find((d) => d.from === user.id || d.to === user.id) ??
    ledger.debts[0];
  const firstOther = group.members.find((m) => m.id !== user.id)?.id ?? "";
  const initial = pick
    ? { from: pick.from, to: pick.to, amount: paiseToRupeeString(pick.paise) }
    : { from: user.id, to: firstOther, amount: "" };

  return (
    <SettleForm
      groupId={id}
      groupName={group.name}
      currentUserId={user.id}
      members={group.members.map((m) => ({ id: m.id, label: m.id === user.id ? "You" : m.name, upiId: m.upiId }))}
      debts={ledger.debts}
      today={todayIST()}
      initial={initial}
      sheet={sheet}
    />
  );
}
