CREATE TABLE "voice_use" (
	"user_id" text PRIMARY KEY NOT NULL,
	"day" date NOT NULL,
	"clips" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "voice_use" ADD CONSTRAINT "voice_use_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;