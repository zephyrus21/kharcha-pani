"use client";

import { useState, useTransition, type CSSProperties } from "react";
import { setKindAction } from "@/app/actions/groups";

const KINDS = [
  { id: "trip", label: "Trip", hint: "Close it when it's over, and share one summary of it all." },
  { id: "home", label: "Home", hint: "For a place you share. Its summary goes month by month." },
  { id: "other", label: "Other", hint: "For anything else you split." },
];

// With a group it is saved as soon as it is picked. Without one it is a field of the form around it.
export function GroupKind({ kind, groupId }: { kind: string; groupId?: string }) {
  const [picked, setPicked] = useState(kind);
  const [, startTransition] = useTransition();
  const at = KINDS.findIndex((k) => k.id === picked);
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="pb-2 text-sm text-muted">Type</legend>
      <div className="segments" style={{ "--n": KINDS.length, "--at": at } as CSSProperties}>
        {KINDS.map((k) => (
          <label key={k.id}>
            <input
              type="radio"
              name="kind"
              value={k.id}
              checked={picked === k.id}
              onChange={() => {
                setPicked(k.id);
                if (groupId) startTransition(() => setKindAction(groupId, k.id));
              }}
              className="sr-only"
            />
            {k.label}
          </label>
        ))}
      </div>
      <p className="note px-1">{KINDS[at].hint}</p>
    </fieldset>
  );
}
