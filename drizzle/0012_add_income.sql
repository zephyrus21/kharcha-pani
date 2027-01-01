CREATE TABLE "income" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"amount_paise" bigint NOT NULL,
	"from_month" text NOT NULL,
	"until_month" text,
	CONSTRAINT "income_amount_positive" CHECK ("income"."amount_paise" > 0),
	CONSTRAINT "income_months_in_order" CHECK ("income"."until_month" >= "income"."from_month")
);
--> statement-breakpoint
ALTER TABLE "income" ADD CONSTRAINT "income_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "income_user_id_idx" ON "income" USING btree ("user_id");