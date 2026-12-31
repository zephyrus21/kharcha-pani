"use client";

import { startTransition, useActionState, useState } from "react";
import { saveBudget } from "@/app/actions/profile";

export function BudgetForm({ saved }: { saved: string }) {
  const [state, formAction, pending] = useActionState(saveBudget, {});
  const [amount, setAmount] = useState(saved);

  return (
    <form
      id="budget"
      onSubmit={(e) => {
        // React would empty the box after the action, even on an error.
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => formAction(data));
      }}
      className="glass flex scroll-mt-5 flex-col gap-3 rounded-[34px] p-5"
    >
      <h2 className="text-[17px] font-medium">Monthly budget</h2>
      <label className="flex flex-col gap-1">
        <span className="text-sm text-muted">Amount (₹)</span>
        <input
          name="budget"
          inputMode="decimal"
          autoComplete="off"
          placeholder="32000"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          className="field"
        />
      </label>
      {(state.error || state.done) && (
        <p role={state.error ? "alert" : "status"} className={`text-sm font-medium ${state.error ? "text-owe" : "text-owed"}`}>
          {state.error ?? state.done}
        </p>
      )}
      <button type="submit" disabled={pending} className="btn disabled:opacity-60">
        {pending ? "Saving…" : "Save budget"}
      </button>
      <p className="text-sm text-muted">The glass on Home fills towards this. Only you can see it. Leave it empty for no budget.</p>
    </form>
  );
}
