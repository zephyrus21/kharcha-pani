import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const users = pgTable("user", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  name: text("name").notNull(),
  // Both are null for a guest: someone added to one group by name, who has no account.
  phone: text("phone").unique(),
  passwordHash: text("password_hash"),
  failedLogins: integer("failed_logins").notNull().default(0),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  // Raised by a password reset; logins made under an older number stop working.
  sessionVersion: integer("session_version").notNull().default(0),
  image: text("image"),
  // Shown to people who share a group, so they can pay this person.
  upiId: text("upi_id"),
  // What the person wants to spend in a month. Null means they have not set one.
  monthlyBudgetPaise: bigint("monthly_budget_paise", { mode: "number" }),
}, (t) => [check("user_login_complete", sql`(${t.phone} is null) = (${t.passwordHash} is null)`)]);

// A person's own categories. A built-in one (see lib/categories.ts) has a row only once it was changed or removed.
// Expenses keep the category's ID, so a removed one stays here to name them.
export const categories = pgTable(
  "category",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    // A built-in ID such as "food", or a UUID.
    id: text("id").notNull(),
    name: text("name").notNull(),
    emoji: text("emoji").notNull(),
    // For each month. Null means no budget.
    budgetPaise: bigint("budget_paise", { mode: "number" }),
    removed: boolean("removed").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.id] }),
    index("category_id_idx").on(t.id),
    check("category_budget_positive", sql`${t.budgetPaise} > 0`),
  ],
);

// Money coming in. Months are "YYYY-MM", both included. No last month means it still comes every month,
// and a one-time income starts and ends in the same month.
export const income = pgTable(
  "income",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    name: text("name").notNull(),
    amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
    fromMonth: text("from_month").notNull(),
    untilMonth: text("until_month"),
  },
  (t) => [
    index("income_user_id_idx").on(t.userId),
    check("income_amount_positive", sql`${t.amountPaise} > 0`),
    check("income_months_in_order", sql`${t.untilMonth} >= ${t.fromMonth}`),
  ],
);

// How many voice clips someone sent on the last day they used it. Each one costs money, so there is a daily limit.
export const voiceUse = pgTable("voice_use", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id),
  day: date("day", { mode: "string" }).notNull(),
  clips: integer("clips").notNull(),
});

export const groups = pgTable("group", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  createdBy: text("created_by")
    .notNull()
    .references(() => users.id),
  inviteToken: text("invite_token").unique(),
  kind: text("kind").notNull().default("other"),
  // A trip that is over: its expenses can't be added to or changed, but people can still settle up.
  closed: boolean("closed").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [check("group_kind_valid", sql`${t.kind} in ('trip', 'home', 'other')`)]);

export const groupMembers = pgTable(
  "group_member",
  {
    groupId: uuid("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
    // This person put the group away. It only leaves their list while they are settled up.
    hidden: boolean("hidden").notNull().default(false),
  },
  (t) => [
    primaryKey({ columns: [t.groupId, t.userId] }),
    index("group_member_user_id_idx").on(t.userId),
  ],
);

export const expenses = pgTable(
  "expense",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    groupId: uuid("group_id").references(() => groups.id, { onDelete: "cascade" }),
    paidBy: text("paid_by")
      .notNull()
      .references(() => users.id),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    description: text("description").notNull().default(""),
    amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
    category: text("category").notNull(),
    spentOn: date("spent_on", { mode: "string" }).notNull(),
    splitType: text("split_type").notNull().default("equal"),
    // Set when a repeating rule created this entry. recurringOn is the due date and is never edited.
    recurringId: uuid("recurring_id").references(() => recurringExpenses.id, { onDelete: "set null" }),
    recurringOn: date("recurring_on", { mode: "string" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("expense_group_id_idx").on(t.groupId),
    uniqueIndex("expense_recurring_id_on_idx").on(t.recurringId, t.recurringOn),
    check("expense_amount_positive", sql`${t.amountPaise} > 0`),
    check(
      "expense_split_type_valid",
      sql`${t.splitType} in ('equal', 'exact', 'percent')`,
    ),
  ],
);

export const expenseSplits = pgTable(
  "expense_split",
  {
    expenseId: uuid("expense_id")
      .notNull()
      .references(() => expenses.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    sharePaise: bigint("share_paise", { mode: "number" }).notNull(),
    percentBp: integer("percent_bp"),
  },
  (t) => [
    primaryKey({ columns: [t.expenseId, t.userId] }),
    index("expense_split_user_id_idx").on(t.userId),
    check("expense_split_share_nonneg", sql`${t.sharePaise} >= 0`),
  ],
);

export const expenseComments = pgTable(
  "expense_comment",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    expenseId: uuid("expense_id")
      .notNull()
      .references(() => expenses.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    text: text("text").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("expense_comment_expense_id_idx").on(t.expenseId)],
);

// A group expense as it was at one moment. Shares are in paise, by user ID.
export type ExpenseSnapshot = {
  description: string;
  amountPaise: number;
  category: string;
  spentOn: string;
  paidBy: string;
  splitType: string;
  shares: Record<string, number>;
};

// Each edit and delete of a group expense. Without `after` it was deleted, so expense_id can't be a reference.
export const groupChanges = pgTable(
  "group_change",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    groupId: uuid("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    expenseId: uuid("expense_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    before: jsonb("before").$type<ExpenseSnapshot>().notNull(),
    after: jsonb("after").$type<ExpenseSnapshot>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("group_change_group_id_idx").on(t.groupId, t.createdAt), index("group_change_expense_id_idx").on(t.expenseId)],
);

// A payment between two members. Sender counts as having paid, receiver as owing (see lib/balances.ts).
export const settlements = pgTable(
  "settlement",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    groupId: uuid("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    fromUser: text("from_user")
      .notNull()
      .references(() => users.id),
    toUser: text("to_user")
      .notNull()
      .references(() => users.id),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
    settledOn: date("settled_on", { mode: "string" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("settlement_group_id_idx").on(t.groupId),
    check("settlement_amount_positive", sql`${t.amountPaise} > 0`),
    check("settlement_different_people", sql`${t.fromUser} <> ${t.toUser}`),
  ],
);

// A repeating rule. Each due date becomes an ordinary expense (see lib/recurring.ts).
export const recurringExpenses = pgTable(
  "recurring_expense",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    groupId: uuid("group_id").references(() => groups.id, { onDelete: "cascade" }),
    paidBy: text("paid_by")
      .notNull()
      .references(() => users.id),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    description: text("description").notNull().default(""),
    amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
    category: text("category").notNull(),
    splitType: text("split_type").notNull().default("equal"),
    frequency: text("frequency").notNull(),
    // The anchor every occurrence is counted from.
    startDate: date("start_date", { mode: "string" }).notNull(),
    nextDate: date("next_date", { mode: "string" }).notNull(),
    endDate: date("end_date", { mode: "string" }),
    paused: boolean("paused").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("recurring_expense_group_id_idx").on(t.groupId),
    index("recurring_expense_created_by_idx").on(t.createdBy),
    index("recurring_expense_next_date_idx").on(t.nextDate),
    check("recurring_expense_amount_positive", sql`${t.amountPaise} > 0`),
    check(
      "recurring_expense_split_type_valid",
      sql`${t.splitType} in ('equal', 'exact', 'percent')`,
    ),
    check(
      "recurring_expense_frequency_valid",
      sql`${t.frequency} in ('weekly', 'monthly', 'yearly')`,
    ),
  ],
);

export const recurringSplits = pgTable(
  "recurring_split",
  {
    recurringId: uuid("recurring_id")
      .notNull()
      .references(() => recurringExpenses.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    sharePaise: bigint("share_paise", { mode: "number" }).notNull(),
    percentBp: integer("percent_bp"),
  },
  (t) => [
    primaryKey({ columns: [t.recurringId, t.userId] }),
    index("recurring_split_user_id_idx").on(t.userId),
    check("recurring_split_share_nonneg", sql`${t.sharePaise} >= 0`),
  ],
);
