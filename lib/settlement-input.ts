import { isDate } from "./dates.ts";
import { parseRupees } from "./money.ts";

export type SettlementInput = { fromUser: string; toUser: string; amountPaise: number; settledOn: string };

function field(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value.trim() : "";
}

// Client-safe: no server imports, so the settle form can reuse it.
export function parseSettlementInput(
  form: FormData,
): { ok: true; value: SettlementInput } | { ok: false; error: string } {
  const fromUser = field(form, "from");
  const toUser = field(form, "to");
  if (fromUser === "" || toUser === "") return { ok: false, error: "Choose who paid and who received." };
  if (fromUser === toUser) return { ok: false, error: "Choose two different people." };

  const amountPaise = parseRupees(field(form, "amount"));
  if (amountPaise === null) return { ok: false, error: "Enter a valid amount, like 1250 or 99.50." };

  const settledOn = field(form, "settledOn");
  if (!isDate(settledOn)) return { ok: false, error: "Enter a valid date." };

  return { ok: true, value: { fromUser, toUser, amountPaise, settledOn } };
}
