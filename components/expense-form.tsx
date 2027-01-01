"use client";

import { startTransition, useActionState, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { saveRecurring } from "@/app/actions/recurring";
import { removeExpense, saveExpense } from "@/app/actions/expenses";
import type { Category } from "@/lib/categories";
import { isDate, type Frequency } from "@/lib/dates";
import { resolveSplits } from "@/lib/expense-input";
import { formatPaise, paiseToRupeeString, parseRupees } from "@/lib/money";
import { parseQuickAdd } from "@/lib/quick-add";
import { repeatSummary } from "@/lib/recurring-input";
import type { Split, SplitType } from "@/lib/split";
import { BackLink, useLeave } from "@/components/leave";
import { SplitFields } from "@/components/split-fields";

type Initial = { amount: string; category: string; description: string; spentOn: string };
export type GroupOption = { id: string; name: string; members: { id: string; label: string }[] };
export type InitialGroup = { groupId: string; paidBy: string; splitType: SplitType; splits: Split[] };

const SAVE_BAR =
  "sticky bottom-0 -mx-5 -mb-5 mt-auto flex flex-col gap-2 rounded-b-[34px] savebar px-5 pt-7 pb-[calc(env(safe-area-inset-bottom)+1rem)]";

const everyone = (members: { id: string }[], on: boolean) =>
  Object.fromEntries(members.map((m) => [m.id, on]));

export function ExpenseForm({
  id,
  initial,
  initialGroup,
  today,
  currentUserId,
  groups,
  categories,
  past,
  preselectGroupId,
  schedule,
  title,
  backHref,
  footer,
  sheet = false,
}: {
  id: string | null;
  initial?: Initial;
  initialGroup?: InitialGroup;
  today: string;
  currentUserId: string;
  groups: GroupOption[];
  categories: Category[];
  // Earlier notes with their category. Shows the line that fills in the rest of a new expense.
  past?: [string, string][];
  preselectGroupId?: string;
  // Shows the Repeat field. With ruleId set, this edits that repeating rule instead of adding an expense.
  schedule?: { ruleId?: string; frequency?: Frequency; endDate?: string };
  title?: string;
  backHref?: string;
  footer?: ReactNode;
  // Inside a sheet the form has no page header, and Save stays put while the fields scroll.
  sheet?: boolean;
}) {
  const ruleId = schedule?.ruleId;
  const editingRule = ruleId !== undefined;
  const back = backHref ?? (initialGroup ? `/groups/${initialGroup.groupId}` : "/");
  const leave = useLeave(back);
  const [state, formAction, pending] = useActionState(
    async (prev: { error?: string }, form: FormData): Promise<{ error?: string }> => {
      if (ruleId !== undefined) return saveRecurring(ruleId, prev, form);
      const result = await saveExpense(id, prev, form);
      if (result.done) leave();
      return result;
    },
    {},
  );
  const [deleting, startDeleting] = useTransition();
  const [repeat, setRepeat] = useState<"" | Frequency>(schedule?.frequency ?? "");
  const [endDate, setEndDate] = useState(schedule?.endDate ?? "");

  const [line, setLine] = useState("");

  // A second tap before the pending state renders must not submit again. Cleared when a new result arrives.
  const sending = useRef(false);
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    sending.current = false;
  }, [state]);
  // Bring the chosen category into view when it starts off the edge of the row, or the quick line picks it.
  useEffect(() => {
    const chosen = strip.current?.querySelector<HTMLElement>("label:has(:checked)");
    if (strip.current && chosen) strip.current.scrollLeft = chosen.offsetLeft - strip.current.clientWidth / 2 + chosen.offsetWidth / 2;
  }, [line]);
  const [amount, setAmount] = useState(initial?.amount ?? "");
  // The one an expense already has stays on offer, even when it was removed or is someone else's.
  const choices = categories.filter((c) => c.state === "active" || c.id === initial?.category);
  const [category, setCategory] = useState(initial?.category ?? choices[0].id);
  const [description, setDescription] = useState(initial?.description ?? "");
  const [spentOn, setSpentOn] = useState(initial?.spentOn ?? today);

  // Fills in only what the new text reads differently, so a field corrected by hand stays as it is.
  function changeLine(next: string) {
    const read = (text: string) => {
      const found = parseQuickAdd(text, today, categories, past ?? []);
      return {
        ...found,
        amount: found.amountPaise === null ? "" : paiseToRupeeString(found.amountPaise).replace(/\.00$/, ""),
        category: text.trim() === "" ? choices[0].id : found.category,
      };
    };
    const before = read(line);
    const after = read(next);
    setLine(next);
    if (after.amount !== before.amount) setAmount(after.amount);
    if (after.description !== before.description) setDescription(after.description);
    if (after.category !== before.category) setCategory(after.category);
    if (after.spentOn !== before.spentOn) setSpentOn(after.spentOn);
  }

  const startGroupId = initialGroup?.groupId ?? preselectGroupId ?? "";
  const membersOf = (groupId: string) => groups.find((g) => g.id === groupId)?.members ?? [];
  const startMembers = membersOf(startGroupId);

  const [groupId, setGroupId] = useState(startGroupId);
  const [paidBy, setPaidBy] = useState(initialGroup?.paidBy ?? currentUserId);
  const [splitType, setSplitType] = useState<SplitType>(initialGroup?.splitType ?? "equal");
  const [checked, setChecked] = useState<Record<string, boolean>>(() =>
    initialGroup
      ? Object.fromEntries(startMembers.map((m) => [m.id, initialGroup.splits.some((s) => s.userId === m.id)]))
      : everyone(startMembers, true),
  );
  const [amounts, setAmounts] = useState<Record<string, string>>(() =>
    Object.fromEntries((initialGroup?.splits ?? []).map((s) => [s.userId, paiseToRupeeString(s.sharePaise)])),
  );
  const [percents, setPercents] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      (initialGroup?.splits ?? []).flatMap((s) =>
        s.percentBp === null ? [] : [[s.userId, paiseToRupeeString(s.percentBp)]],
      ),
    ),
  );

  // Changing the group puts payer and split back to defaults. Switching split type keeps what was typed.
  function changeGroup(next: string) {
    setGroupId(next);
    setPaidBy(currentUserId);
    setSplitType("equal");
    setChecked(everyone(membersOf(next), true));
    setAmounts({});
    setPercents({});
  }

  const members = membersOf(groupId);
  const amountPaise = parseRupees(amount);
  const memberIds = members.map((m) => m.id).filter((userId) => checked[userId]);
  const typed = splitType === "exact" ? amounts : splitType === "percent" ? percents : {};
  // Only people with a field on screen: a repeating expense may still list someone who was removed.
  const values = Object.fromEntries(members.flatMap((m) => (typed[m.id] === undefined ? [] : [[m.id, typed[m.id]]])));
  const preview = groupId && amountPaise !== null ? resolveSplits(splitType, amountPaise, memberIds, values) : null;
  const shares = preview?.ok ? Object.fromEntries(preview.splits.map((s) => [s.userId, s.sharePaise])) : {};
  const status =
    preview && amountPaise !== null
      ? preview.ok
        ? { ok: true, text: `Adds up to ${formatPaise(amountPaise)}` }
        : { ok: false, text: preview.error }
      : null;

  const groupName = groups.find((g) => g.id === groupId)?.name;

  const endValid = endDate === "" || isDate(endDate);
  const scheduleText =
    repeat !== "" && !editingRule && isDate(spentOn) && endValid
      ? repeatSummary({ frequency: repeat, date: spentOn, endDate: endDate || null }, today)
      : "";

  const noteField = (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="text-sm text-muted">Note</span>
      <input
        name="description"
        required
        maxLength={200}
        autoComplete="off"
        placeholder="Dinner at Dominos"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        className="field"
      />
    </label>
  );

  const form = (
        <form
          action={formAction}
          onSubmit={(e) => {
            // React resets the form after an action, which puts the category back to its default even on an error.
            e.preventDefault();
            if (sending.current) return;
            sending.current = true;
            const data = new FormData(e.currentTarget);
            startTransition(() => formAction(data));
          }}
          className={sheet ? "flex min-h-0 flex-1 flex-col" : "glass rise flex flex-1 flex-col rounded-[34px] p-5"}
        >
          <div className={`flex flex-col gap-3 ${sheet ? "-mx-[22px] min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-[22px]" : ""}`}>
          {past ? (
            <input
              aria-label="Quick add"
              placeholder="Try “250 chai”"
              autoFocus
              autoComplete="off"
              enterKeyHint="done"
              maxLength={200}
              value={line}
              onChange={(e) => changeLine(e.target.value)}
              onKeyDown={(e) => {
                // Closes the keyboard to show what was filled in. Only Save saves.
                if (e.key !== "Enter") return;
                e.preventDefault();
                e.currentTarget.blur();
              }}
              className="field shrink-0"
            />
          ) : (
            noteField
          )}
          <label className="flex items-center border-b-2 border-transparent focus-within:border-line" style={{ fontStretch: "82%" }}>
            <span className="sr-only">Amount (₹)</span>
            <span aria-hidden="true" className="text-[66px] leading-none font-[750]">
              ₹
            </span>
            <input
              name="amount"
              inputMode="decimal"
              autoFocus={!past}
              autoComplete="off"
              placeholder="0"
              value={amount}
              style={{ fontSize: Math.min(66, Math.floor(560 / Math.max(amount.length, 1))) }}
              onChange={(e) => setAmount(e.target.value)}
              className="min-h-[72px] w-full min-w-0 bg-transparent leading-none font-[750] tracking-tight tabular-nums text-ink outline-none placeholder:text-muted/50"
            />
          </label>

          <fieldset className="min-w-0">
            <legend className="sr-only">Category</legend>
            <div ref={strip} className={`strip py-2 ${sheet ? "-mx-[22px] px-[22px]" : "-mx-5 px-5"}`}>
              {choices.map((c) => (
                <label
                  key={c.id}
                  className="flex h-[62px] max-w-32 min-w-[76px] shrink-0 cursor-pointer flex-col items-center justify-center rounded-[20px] bg-chip px-2 text-sm font-medium shadow-[inset_0_0_0_1px_var(--color-line)] transition-[scale,background-color,color] duration-300 ease-(--spring) has-[:checked]:scale-105 has-[:checked]:bg-act has-[:checked]:text-on-act has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-act"
                >
                  <input
                    type="radio"
                    name="category"
                    value={c.id}
                    checked={category === c.id}
                    onChange={() => setCategory(c.id)}
                    className="sr-only"
                  />
                  <span aria-hidden="true" className="text-[21px] leading-tight">
                    {c.emoji}
                  </span>
                  <span className="max-w-full truncate">{c.label}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="grid grid-cols-2 gap-3">
          {past && noteField}
          <label className="flex min-w-0 flex-col gap-1">
            <span className="text-sm text-muted">{editingRule ? "Next date" : "Date"}</span>
            <input
              type="date"
              name="spentOn"
              value={spentOn}
              onChange={(e) => setSpentOn(e.target.value)}
              className="field"
            />
          </label>
          {schedule && (
            <>
              <label className="flex flex-col gap-1">
                <span className="text-sm text-muted">Repeat</span>
                <select
                  name="repeat"
                  value={repeat}
                  onChange={(e) => setRepeat(e.target.value as "" | Frequency)}
                  className="field"
                >
                  {!editingRule && <option value="">Never</option>}
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly</option>
                  <option value="yearly">Yearly</option>
                </select>
              </label>

              {repeat !== "" && (
                <label className="flex flex-col gap-1">
                  <span className="text-sm text-muted">End date (optional)</span>
                  <input
                    type="date"
                    name="endDate"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="field"
                  />
                </label>
              )}

              {scheduleText && <p className="col-span-2 text-sm text-muted">{scheduleText}</p>}
              {editingRule && <p className="col-span-2 text-sm text-muted">Changes apply to future expenses only.</p>}
            </>
          )}
          {initialGroup ? (
            <p className="col-span-2 text-sm text-muted">
              Group: <span className="font-semibold text-ink">{groupName}</span>
            </p>
          ) : (
            groups.length > 0 && (
              <label className="col-span-2 flex min-w-0 flex-col gap-1">
                <span className="text-sm text-muted">Add to</span>
                <select
                  name="groupId"
                  value={groupId}
                  onChange={(e) => changeGroup(e.target.value)}
                  className="field"
                >
                  <option value="">Personal</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </label>
            )
          )}
          </div>

          {groupId && (
            <SplitFields
              members={members}
              currentUserId={currentUserId}
              paidBy={paidBy}
              onPaidBy={setPaidBy}
              splitType={splitType}
              onSplitType={setSplitType}
              checked={checked}
              onChecked={(userId, on) => setChecked((prev) => ({ ...prev, [userId]: on }))}
              amounts={amounts}
              onAmount={(userId, v) => setAmounts((prev) => ({ ...prev, [userId]: v }))}
              percents={percents}
              onPercent={(userId, v) => setPercents((prev) => ({ ...prev, [userId]: v }))}
              shares={shares}
              status={status}
            />
          )}
          </div>

          <div className={sheet ? "flex flex-col gap-2 pt-3" : SAVE_BAR}>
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
              {pending ? "Saving…" : editingRule ? "Save" : "Save expense"}
            </button>
          </div>
        </form>
  );
  if (sheet) return form;

  return (
      <main className="flex flex-1 flex-col gap-6 px-5 pb-6">
        <header className="flex items-center gap-2 px-1">
          <BackLink fallback={back} />
          <h1 className="text-xl font-bold">{title ?? (id === null ? "New expense" : "Edit expense")}</h1>
        </header>

        {form}

        {id !== null && (
          <button
            type="button"
            disabled={deleting}
            onClick={() => {
              if (!window.confirm("Delete this expense?")) return;
              startDeleting(async () => {
                await removeExpense(id);
                leave();
              });
            }}
            className="glass press flex min-h-13 w-full cursor-pointer items-center justify-center rounded-full text-base font-semibold text-owe transition-[scale] duration-300 ease-(--spring) disabled:opacity-60"
          >
            {deleting ? "Deleting…" : "Delete expense"}
          </button>
        )}

        {footer}
      </main>
  );
}
