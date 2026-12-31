CREATE TABLE "category" (
	"user_id" text NOT NULL,
	"id" text NOT NULL,
	"name" text NOT NULL,
	"emoji" text NOT NULL,
	"budget_paise" bigint,
	"removed" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "category_user_id_id_pk" PRIMARY KEY("user_id","id"),
	CONSTRAINT "category_budget_positive" CHECK ("category"."budget_paise" > 0)
);
--> statement-breakpoint
ALTER TABLE "category" ADD CONSTRAINT "category_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "category_id_idx" ON "category" USING btree ("id");