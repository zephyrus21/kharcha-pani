import { findCategory, sameName, toOwnCategories } from "./categories.ts";
import { totalsBy } from "./balances.ts";
import { fullDate, isDate, shortDate } from "./dates.ts";
import { getMyDebts } from "./home.ts";
import { insightsHref } from "./insights-href.ts";
import { getSpending } from "./insights.ts";
import { formatPaise } from "./money.ts";
import { dayName, type DebtQuestion, type Outcome, type SpendingQuestion, type VoiceContext } from "./voice.ts";

// The AI only says what was asked. Every number here comes from the person's own expenses.
export async function answerSpending(userId: string, asked: SpendingQuestion, context: VoiceContext): Promise<Outcome> {
  const { today, categories, allCategories, groups } = context;
  const failed = (message: string): Outcome => ({ kind: "failed", note: "Your spending", message });
  let from = isDate(asked.from) ? asked.from : `${today.slice(0, 7)}-01`;
  let to = isDate(asked.to) ? asked.to : today;
  if (from > to) [from, to] = [to, from];

  // Leaving out something that wasn't understood would answer a different question.
  const category = categories.find((c) => c.id === asked.category);
  if (asked.category && !category) return failed("I didn't get which category. Say its name as it is in the app.");
  const named = groups.filter((g) => sameName(g.name.trim(), asked.group));
  const personal = named.length === 0 && asked.group === "personal";
  if (asked.group && !personal && named.length !== 1)
    return failed(named.length === 0 ? `You have no group called ${asked.group}.` : `You have more than one group called ${asked.group}.`);

  const words = asked.words.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = toOwnCategories(allCategories, await getSpending(userId, from, to)).filter(
    (r) =>
      (!category || r.category === category.id) &&
      (!asked.group || (personal ? r.groupId === null : r.groupId === named[0].id)) &&
      words.every((word) => r.description.toLowerCase().includes(word)),
  );
  const total = rows.reduce((sum, r) => sum + r.sharePaise, 0);

  const sameYear = from.slice(0, 4) === today.slice(0, 4) && to.slice(0, 4) === today.slice(0, 4);
  const show = sameYear ? shortDate : fullDate;
  const about = [
    asked.words && `“${asked.words}”`,
    category?.label,
    personal ? "personal only" : named[0]?.name,
    from === to ? dayName(from, today) : `${show(from)} to ${show(to)}`,
  ].filter(Boolean);
  const top = totalsBy(rows.map((r) => ({ category: r.category, paise: r.sharePaise })), (r) => r.category).slice(0, 3);
  const count = rows.length === 1 ? "1 expense" : `${rows.length} expenses`;
  return {
    kind: "answer",
    title: formatPaise(total),
    lines: [
      about.join(", "),
      rows.length === 0 ? "Nothing found" : rows.some((r) => r.groupId !== null) ? `${count}, counting only your share` : count,
      ...(category || top.length < 2 ? [] : [`Most on ${top.map((t) => `${findCategory(allCategories, t.key).label} ${formatPaise(t.paise)}`).join(", ")}`]),
    ],
    href: asked.words
      ? `/insights?q=${encodeURIComponent(asked.words)}`
      : insightsHref({ range: "custom", from, to, where: personal ? "personal" : (named[0]?.id ?? ""), category: category?.id ?? "" }),
  };
}

export async function answerDebts(userId: string, asked: DebtQuestion, { groups }: VoiceContext): Promise<Outcome> {
  const debts = (await getMyDebts(userId)).filter(
    (d) => (!asked.person || sameName(d.name.trim(), asked.person)) && (!asked.group || sameName(d.groupName.trim(), asked.group)),
  );
  if (debts.length === 0) {
    const failed = (message: string): Outcome => ({ kind: "failed", note: "Who owes whom", message });
    const within = groups.filter((g) => !asked.group || sameName(g.name.trim(), asked.group));
    if (asked.group && within.length === 0) return failed(`You have no group called ${asked.group}.`);
    if (asked.person && !within.some((g) => g.members.some((m) => m.id !== userId && sameName(m.label.trim(), asked.person))))
      return failed(asked.group ? `${asked.person} isn't in ${asked.group}.` : `You have no group with ${asked.person}.`);
    return {
      kind: "answer",
      title: "All settled up",
      lines: [[asked.person && `You and ${asked.person}`, asked.group && `in ${asked.group}`].filter(Boolean).join(" ") || "Nobody owes anybody"],
      href: null,
    };
  }
  const say = (d: (typeof debts)[number]) => (d.iOwe ? `You owe ${d.name} ${formatPaise(d.paise)}` : `${d.name} owes you ${formatPaise(d.paise)}`);
  const href = debts.every((d) => d.groupId === debts[0].groupId) ? `/groups/${debts[0].groupId}` : null;
  if (debts.length === 1) return { kind: "answer", title: say(debts[0]), lines: [`In ${debts[0].groupName}`], href };
  const total = (iOwe: boolean) => debts.filter((d) => d.iOwe === iOwe).reduce((sum, d) => sum + d.paise, 0);
  const [owe, owed] = [total(true), total(false)];
  return {
    kind: "answer",
    title: [owe > 0 && `You owe ${formatPaise(owe)}`, owed > 0 && `${owe > 0 ? "you" : "You"} are owed ${formatPaise(owed)}`].filter(Boolean).join(", "),
    lines: debts.map((d) => `${say(d)} in ${d.groupName}`),
    href,
  };
}
