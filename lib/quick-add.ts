import type { Category } from "./categories.ts";
import { daysBefore } from "./dates.ts";
import { parseRupees } from "./money.ts";

// Everyday words for the built-in categories. Plurals are matched too.
const WORDS: Record<string, string> = {
  food: "chai tea coffee breakfast lunch dinner snack pizza burger biryani dosa samosa restaurant cafe swiggy zomato dominos",
  groceries: "grocery vegetable sabzi milk doodh fruit atta rice egg blinkit zepto bigbasket instamart",
  transport: "auto cab taxi uber ola rapido metro bus petrol diesel fuel parking toll",
  bills: "bill electricity wifi internet recharge water gas broadband",
  shopping: "clothes shoe shirt amazon flipkart myntra",
  health: "medicine doctor chemist pharmacy gym hospital",
  fun: "movie netflix party concert game",
  travel: "flight train hotel trip",
};
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const NUMBER = "(\\d+(?:\\.\\d{1,2})?)( ?k(?![a-z]))?";
const MAX_PAISE = 99_999_999_99;

// Reads a line such as "250 chai" or "auto to office 120 yesterday".
// `past` holds earlier notes in lower case with their category, newest first.
// ponytail: fixed rules for one expense in English; a language model could read longer sentences.
export function parseQuickAdd(text: string, today: string, categories: Category[], past: [string, string][]) {
  // One way to write things: no commas inside numbers, ₹ for every kind of rupee, a space between a word and a price.
  let rest = ` ${text} `
    .replace(/(\d),(?=\d)/g, "$1")
    .replace(/(^|[^a-z])(?:inr|rs\.?|rupees?|rupaye?|bucks)(?![a-z])/gi, "$1₹")
    .replace(/\/-/g, "₹")
    .replace(/\.(?!\d)|[!?()=:,;]| - |-(?=\d)/g, " ")
    .replace(/(\d\d)(?=[a-z]{3})/gi, "$1 ")
    .replace(/([a-z]{3})(?=\d\d)/gi, "$1 ")
    .replace(/\s+/g, " ");
  const cut = (match: RegExpExecArray | null) => {
    if (match) rest = `${rest.slice(0, match.index)} ${rest.slice(match.index + match[0].length)}`.replace(/\s+/g, " ");
    return match;
  };

  const day = cut(/ (day before yesterday|yesterday|today) /i.exec(rest))?.[1].toLowerCase();
  const weekday = day ? undefined : cut(new RegExp(` (?:on |last )?(${DAYS.join("|")}) `, "i").exec(rest))?.[1].toLowerCase();
  const back =
    weekday ? (new Date(today).getUTCDay() - DAYS.indexOf(weekday) + 7) % 7 || 7
    : day === "yesterday" ? 1
    : day === "day before yesterday" ? 2
    : 0;

  const paise = (match: RegExpExecArray) => {
    const value = (parseRupees(match[1]) ?? 0) * (match[2] ? 1000 : 1);
    return value > MAX_PAISE ? 0 : value;
  };
  // A price marked as rupees first. Otherwise the biggest number, so "2 coffees 180" costs 180.
  const price =
    new RegExp(`₹ ?${NUMBER}`, "i").exec(rest) ??
    new RegExp(`${NUMBER} ?₹`, "i").exec(rest) ??
    [...rest.matchAll(new RegExp(` ${NUMBER}(?= )`, "gi"))]
      .filter((match) => parseRupees(match[1]) !== null)
      .sort((a, b) => paise(b) - paise(a))[0] ??
    null;
  const amountPaise = price && paise(price) ? paise(price) : null;
  cut(price);

  const note = rest
    .replace(/₹/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(i )?(spent|paid|gave|add)( |$)/i, "")
    .replace(/^((for|on|at|of) )+/i, "")
    .replace(/( (for|on|at|of|only|costs?|was|is))+$/i, "");
  // "chai" becomes "Chai", while "iPhone" stays as typed.
  const description = /^[a-z]+( |$)/.test(note) ? note[0].toUpperCase() + note.slice(1) : note;

  const lower = note.toLowerCase();
  const words = lower.split(" ").flatMap((word) => [word, word.replace(/s$/, ""), word.replace(/ies$/, "y")]);
  const active = categories.filter((c) => c.state === "active");
  const before = past.find(([old]) => old === lower)?.[1];
  const found =
    active.find((c) => c.id === before) ??
    active.find((c) => ` ${lower} `.includes(` ${c.label.toLowerCase()} `)) ??
    active.find((c) => WORDS[c.id]?.split(" ").some((word) => words.includes(word)));

  return { amountPaise, description, category: found?.id ?? "other", spentOn: daysBefore(today, back) };
}
