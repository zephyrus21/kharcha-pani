CREATE TABLE "recurring_expense" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" uuid,
	"paid_by" text NOT NULL,
	"created_by" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"amount_paise" bigint NOT NULL,
	"category" text NOT NULL,
	"split_type" text DEFAULT 'equal' NOT NULL,
	"frequency" text NOT NULL,
	"start_date" date NOT NULL,
	"next_date" date NOT NULL,
	"end_date" date,
	"paused" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recurring_expense_amount_positive" CHECK ("recurring_expense"."amount_paise" > 0),
	CONSTRAINT "recurring_expense_split_type_valid" CHECK ("recurring_expense"."split_type" in ('equal', 'exact', 'percent')),
	CONSTRAINT "recurring_expense_frequency_valid" CHECK ("recurring_expense"."frequency" in ('weekly', 'monthly', 'yearly'))
);
--> statement-breakpoint
CREATE TABLE "recurring_split" (
	"recurring_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"share_paise" bigint NOT NULL,
	"percent_bp" integer,
	CONSTRAINT "recurring_split_recurring_id_user_id_pk" PRIMARY KEY("recurring_id","user_id"),
	CONSTRAINT "recurring_split_share_nonneg" CHECK ("recurring_split"."share_paise" >= 0)
);
--> statement-breakpoint
ALTER TABLE "expense" ADD COLUMN "recurring_id" uuid;--> statement-breakpoint
ALTER TABLE "expense" ADD COLUMN "recurring_on" date;--> statement-breakpoint
ALTER TABLE "recurring_expense" ADD CONSTRAINT "recurring_expense_group_id_group_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."group"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_expense" ADD CONSTRAINT "recurring_expense_paid_by_user_id_fk" FOREIGN KEY ("paid_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_expense" ADD CONSTRAINT "recurring_expense_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_split" ADD CONSTRAINT "recurring_split_recurring_id_recurring_expense_id_fk" FOREIGN KEY ("recurring_id") REFERENCES "public"."recurring_expense"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_split" ADD CONSTRAINT "recurring_split_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "recurring_expense_group_id_idx" ON "recurring_expense" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "recurring_expense_created_by_idx" ON "recurring_expense" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "recurring_expense_next_date_idx" ON "recurring_expense" USING btree ("next_date");--> statement-breakpoint
CREATE INDEX "recurring_split_user_id_idx" ON "recurring_split" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "expense" ADD CONSTRAINT "expense_recurring_id_recurring_expense_id_fk" FOREIGN KEY ("recurring_id") REFERENCES "public"."recurring_expense"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "expense_recurring_id_on_idx" ON "expense" USING btree ("recurring_id","recurring_on");