"use client";

import { startTransition, useActionState, useState } from "react";
import { createGroupAction } from "@/app/actions/groups";
import { GroupKind } from "@/components/group-kind";

export function GroupForm() {
  const [state, formAction, pending] = useActionState(createGroupAction, {});
  const [name, setName] = useState("");

  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        // React resets the form after an action, which would clear the typed name on an error.
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => formAction(data));
      }}
      className="glass rise flex flex-col gap-6 rounded-[34px] p-5"
    >
      <label className="flex flex-col gap-1">
        <span className="text-sm text-muted">Group name</span>
        <input
          name="name"
          maxLength={60}
          autoFocus
          autoComplete="off"
          placeholder="Goa trip, Flat 4B"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="field"
        />
      </label>

      <GroupKind kind="other" />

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
        {pending ? "Creating…" : "Create"}
      </button>
    </form>
  );
}
