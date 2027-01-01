"use client";

import { startTransition, useActionState, useState } from "react";
import { addIncomeAction } from "@/app/actions/income";

export function IncomeForm({ month }: { month: string }) {
  const [amount, setAmount] = useState("");
  const [state, formAction, pending] = useActionState(async (prev: { error?: string; done?: string }, form: FormData) => {
    const next = await addIncomeAction(prev, form);
    if (next.done) setAmount("");
    return next;
  }, {});

  return (
    <form
      onSubmit={(e) => {
        // React would put every field back to its start after the action, even on an error.
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => formAction(data));
      }}
      className="glass flex flex-col gap-3 rounded-[34px] p-5"
    >
      <h2 className="text-[17px] font-medium">Add income</h2>
      <div className="grid grid-cols-2 gap-3">
        <label className="flex min-w-0 flex-col gap-1">
          <span className="text-sm text-muted">Name</span>
          <input name="name" required maxLength={60} autoComplete="off" defaultValue="Salary" className="field" />
        </label>
        <label className="flex min-w-0 flex-col gap-1">
          <span className="text-sm text-muted">Amount (₹)</span>
          <input
            name="amount"
            required
            inputMode="decimal"
            autoComplete="off"
            placeholder="85000"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="field"
          />
        </label>
        <label className="col-span-2 flex min-w-0 flex-col gap-1">
          <span className="text-sm text-muted">How often</span>
          <select name="repeat" className="field">
            <option value="monthly">Every month</option>
            <option value="once">Only once</option>
          </select>
        </label>
        <label className="col-span-2 flex min-w-0 flex-col gap-1">
          <span className="text-sm text-muted">Month</span>
          <input type="month" name="month" required placeholder="2026-12" defaultValue={month} className="field" />
        </label>
      </div>
      {(state.error || state.done) && (
        <p role={state.error ? "alert" : "status"} className={`text-sm font-medium ${state.error ? "text-owe" : "text-owed"}`}>
          {state.error ?? state.done}
        </p>
      )}
      <button type="submit" disabled={pending} className="btn disabled:opacity-60">
        {pending ? "Adding…" : "Add income"}
      </button>
      <p className="text-sm text-muted">
        Got a raise? Add it with the same name and the month it starts. Earlier months keep the old amount. Only you can see this.
      </p>
    </form>
  );
}
