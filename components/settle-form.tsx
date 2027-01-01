"use client";

import Link from "next/link";
import { startTransition, useActionState, useRef, useEffect, useState } from "react";
import { recordSettlement } from "@/app/actions/settlements";
import { UpiPay } from "@/components/upi-pay";
import { paiseToRupeeString, parseRupees } from "@/lib/money";

type Member = { id: string; label: string; upiId: string | null };
type Debt = { from: string; to: string; paise: number };

// Suggested amount for a pair, as the rupee string the amount field shows.
function suggested(debts: Debt[], from: string, to: string): string {
  const debt = debts.find((d) => d.from === from && d.to === to);
  return debt ? paiseToRupeeString(debt.paise) : "";
}

export function SettleForm({
  groupId,
  groupName,
  currentUserId,
  members,
  debts,
  today,
  initial,
  sheet = false,
}: {
  groupId: string;
  groupName: string;
  currentUserId: string;
  members: Member[];
  debts: Debt[];
  today: string;
  initial: { from: string; to: string; amount: string };
  sheet?: boolean;
}) {
  const [state, formAction, pending] = useActionState(recordSettlement.bind(null, groupId), {});
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [amount, setAmount] = useState(initial.amount);
  const [amountEdited, setAmountEdited] = useState(false);
  const [settledOn, setSettledOn] = useState(today);

  // A second tap before the pending state renders must not submit again. Cleared when a new result arrives.
  const sending = useRef(false);
  useEffect(() => {
    sending.current = false;
  }, [state]);

  // Changing a person fills in that pair's suggested amount, unless the amount was typed by hand.
  function choose(nextFrom: string, nextTo: string) {
    setFrom(nextFrom);
    setTo(nextTo);
    if (!amountEdited) setAmount(suggested(debts, nextFrom, nextTo));
  }

  // Only for money I am paying to someone who has added a UPI ID.
  const payee = from === currentUserId && to !== currentUserId ? members.find((m) => m.id === to) : undefined;

  const form = (
      <form
        action={formAction}
        onSubmit={(e) => {
          // Same pattern as the expense form: React resets the form after an action, so the data is read first.
          e.preventDefault();
          if (sending.current) return;
          sending.current = true;
          const data = new FormData(e.currentTarget);
          startTransition(() => formAction(data));
        }}
        className={sheet ? "flex min-h-0 flex-1 flex-col" : "glass rise flex flex-1 flex-col rounded-[34px] p-5"}
      >
        <div className={`flex flex-col gap-3 ${sheet ? "-mx-[22px] min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-[22px]" : ""}`}>
        {sheet && <p className="text-[17px] font-medium">Settle up in {groupName}</p>}
          <label className="-mt-3 flex items-center border-b-2 border-transparent focus-within:border-line" style={{ fontStretch: "82%" }}>
            <span className="sr-only">Amount (₹)</span>
            <span aria-hidden="true" className="text-[66px] leading-none font-[750]">
              ₹
            </span>
            <input
              name="amount"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0"
              value={amount}
              style={{ fontSize: Math.min(66, Math.floor(560 / Math.max(amount.length, 1))) }}
              onChange={(e) => {
                setAmount(e.target.value);
                setAmountEdited(true);
              }}
              className="min-h-[72px] w-full min-w-0 bg-transparent leading-none font-[750] tracking-tight tabular-nums text-ink outline-none placeholder:text-muted/50"
            />
          </label>
        <div className="grid grid-cols-2 gap-3">
        <label className="flex min-w-0 flex-col gap-1">
          <span className="text-sm text-muted">Who paid</span>
          <select
            name="from"
            value={from}
            onChange={(e) => choose(e.target.value, to)}
            className="field"
          >
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </label>

        <label className="flex min-w-0 flex-col gap-1">
          <span className="text-sm text-muted">Who received</span>
          <select
            name="to"
            value={to}
            onChange={(e) => choose(from, e.target.value)}
            className="field"
          >
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </label>


        <label className="flex min-w-0 flex-col gap-1">
          <span className="text-sm text-muted">Date</span>
          <input
            type="date"
            name="settledOn"
            value={settledOn}
            onChange={(e) => setSettledOn(e.target.value)}
            className="field"
          />
        </label>
        </div>
        {payee?.upiId && (
          <UpiPay upiId={payee.upiId} name={payee.label} paise={parseRupees(amount)} note={groupName} />
        )}
        </div>

        <div className={sheet ? "flex flex-col gap-2 pt-3" : "sticky bottom-0 -mx-5 -mb-5 mt-auto flex flex-col gap-2 rounded-b-[34px] savebar px-5 pt-7 pb-[calc(env(safe-area-inset-bottom)+1rem)]"}>
          <p className="text-sm text-muted">This only records a payment. It doesn&apos;t move any money.</p>
          {state.error && (
            <p key={state.error} role="alert" className="nudge text-sm font-medium text-owe">
              {state.error}
            </p>
          )}
          <button
            type="submit"
            disabled={pending}
            className="btn disabled:opacity-60"
          >
            {pending ? "Saving…" : "Record payment"}
          </button>
        </div>
      </form>
  );
  if (sheet) return form;

  return (
    <main className="flex flex-1 flex-col gap-6 px-5 pb-6">
      <header className="flex items-center gap-2 px-1">
        <Link
          href={`/groups/${groupId}`}
          className="flex min-h-11 items-center pr-3 text-base font-semibold text-ink"
        >
          ← Back
        </Link>
        <h1 className="text-xl font-bold">Settle up</h1>
      </header>

      {form}
    </main>
  );
}
