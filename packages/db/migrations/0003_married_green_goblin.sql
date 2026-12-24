-- Pre-check for the unique partial index at the end of this migration
-- (plan §8 risk 6, recorded in the step 6.4 S1 commit): on an existing
-- populated database, duplicate (client_user, mailbox, message_uid) rows
-- would abort CREATE UNIQUE INDEX. Collapse each duplicate group to its
-- lowest id (the earliest transferred copy), deleting the join rows that
-- reference the dropped duplicates first — both joins restrict by FK.
-- No-op on a fresh database. `files` rows referenced ONLY by a dropped
-- duplicate's join row become orphans (not deleted here); acceptable for
-- an edge-case dedup, recorded in the stage report.
DELETE FROM email_messages_to_files WHERE email_messages_id IN (
  SELECT d.id FROM (
    SELECT id, row_number() OVER (
      PARTITION BY client_user, mailbox, message_uid ORDER BY id ASC
    ) AS rn
    FROM email_messages
    WHERE message_uid IS NOT NULL
  ) d WHERE d.rn > 1
);--> statement-breakpoint
DELETE FROM orders_to_email_messages WHERE email_message_id IN (
  SELECT d.id FROM (
    SELECT id, row_number() OVER (
      PARTITION BY client_user, mailbox, message_uid ORDER BY id ASC
    ) AS rn
    FROM email_messages
    WHERE message_uid IS NOT NULL
  ) d WHERE d.rn > 1
);--> statement-breakpoint
DELETE FROM email_messages WHERE id IN (
  SELECT d.id FROM (
    SELECT id, row_number() OVER (
      PARTITION BY client_user, mailbox, message_uid ORDER BY id ASC
    ) AS rn
    FROM email_messages
    WHERE message_uid IS NOT NULL
  ) d WHERE d.rn > 1
);--> statement-breakpoint
CREATE TABLE "email_oauth_tokens" (
	"id" serial PRIMARY KEY NOT NULL,
	"email_credentials_id" integer NOT NULL,
	"access_token" text NOT NULL,
	"refresh_token" text,
	"expires_at" timestamp,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"created_by_id" varchar(255),
	"updated_by_id" varchar(255)
);
--> statement-breakpoint
CREATE TABLE "email_sync_states" (
	"id" serial PRIMARY KEY NOT NULL,
	"email_credentials_id" integer NOT NULL,
	"mailbox" varchar NOT NULL,
	"last_uid" integer DEFAULT 0 NOT NULL,
	"uid_validity" integer,
	"status" varchar(16) DEFAULT 'idle' NOT NULL,
	"last_synced_at" timestamp,
	"last_error" text,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"created_by_id" varchar(255),
	"updated_by_id" varchar(255)
);
--> statement-breakpoint
ALTER TABLE "email_credentials" ADD COLUMN "auth_type" varchar(16) DEFAULT 'password' NOT NULL;--> statement-breakpoint
ALTER TABLE "email_credentials" ADD COLUMN "smtp_host" varchar(255);--> statement-breakpoint
ALTER TABLE "email_credentials" ADD COLUMN "smtp_port" integer;--> statement-breakpoint
ALTER TABLE "email_credentials" ADD COLUMN "smtp_secure" boolean;--> statement-breakpoint
ALTER TABLE "email_credentials" ADD COLUMN "signature" text;--> statement-breakpoint
ALTER TABLE "email_messages" ADD COLUMN "seen" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "email_messages" ADD COLUMN "starred" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "email_messages" ADD COLUMN "in_reply_to" varchar(255);--> statement-breakpoint
ALTER TABLE "email_messages" ADD COLUMN "message_references" text;--> statement-breakpoint
ALTER TABLE "email_messages" ADD COLUMN "thread_key" varchar(255);--> statement-breakpoint
ALTER TABLE "email_messages" ADD COLUMN "uid_validity" integer;--> statement-breakpoint
ALTER TABLE "email_oauth_tokens" ADD CONSTRAINT "email_oauth_tokens_email_credentials_id_email_credentials_id_fk" FOREIGN KEY ("email_credentials_id") REFERENCES "public"."email_credentials"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_sync_states" ADD CONSTRAINT "email_sync_states_email_credentials_id_email_credentials_id_fk" FOREIGN KEY ("email_credentials_id") REFERENCES "public"."email_credentials"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "email_oauth_tokens_email_credentials_id_idx" ON "email_oauth_tokens" USING btree ("email_credentials_id");--> statement-breakpoint
CREATE UNIQUE INDEX "email_sync_states_email_credentials_id_mailbox_idx" ON "email_sync_states" USING btree ("email_credentials_id","mailbox");--> statement-breakpoint
CREATE INDEX "email_messages_mailbox_seen_idx" ON "email_messages" USING btree ("mailbox","seen");--> statement-breakpoint
CREATE INDEX "email_messages_mailbox_starred_idx" ON "email_messages" USING btree ("mailbox","starred");--> statement-breakpoint
CREATE INDEX "email_messages_thread_key_idx" ON "email_messages" USING btree ("thread_key");--> statement-breakpoint
CREATE INDEX "email_messages_mailbox_date_id_idx" ON "email_messages" USING btree ("mailbox","date" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "email_messages_client_user_mailbox_uid_idx" ON "email_messages" USING btree ("client_user","mailbox","message_uid") WHERE "email_messages"."message_uid" IS NOT NULL;