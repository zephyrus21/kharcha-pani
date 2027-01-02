"use client";

import { useActionState } from "react";
import { addGuestAction } from "@/app/actions/groups";

export function GuestForm({ groupId }: { groupId: string }) {
  const [state, formAction, pending] = useActionState(addGuestAction.bind(null, groupId), {});
  return (
    <form action={formAction} className="glass flex flex-col gap-3 rounded-[30px] p-5">
      <label htmlFor="guest-name" className="font-semibold">
        Add someone without the app
      </label>
      <p className="note -mt-2">Split with them now. If they join with the invite link later, they can pick their name.</p>
      <div className="flex gap-2">
        {/* React empties the form after each try, so a name that was refused is put back. */}
        <input
          id="guest-name"
          name="name"
          required
          maxLength={60}
          autoComplete="off"
          placeholder="Their name"
          defaultValue={state.name}
          className="field min-w-0 flex-1"
        />
        <button type="submit" disabled={pending} className="btn btn-small shrink-0 px-5! disabled:opacity-60">
          {pending ? "Adding…" : "Add"}
        </button>
      </div>
      {state.error && (
        <p role="alert" className="text-sm font-medium text-owe">
          {state.error}
        </p>
      )}
    </form>
  );
}
