ALTER TABLE "dossier_documents" ADD COLUMN "current_pinned" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE TABLE "dossier_queue_items" (
	"id" text PRIMARY KEY NOT NULL,
	"dossier_id" text NOT NULL,
	"key" text NOT NULL,
	"kind" text NOT NULL,
	"doc_number" text,
	"version_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"detail" text DEFAULT '' NOT NULL,
	"resolution" text,
	"resolution_note" text,
	"resolved_by" text,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "dossier_queue_items" ADD CONSTRAINT "dossier_queue_items_dossier_id_dossiers_id_fk" FOREIGN KEY ("dossier_id") REFERENCES "public"."dossiers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "dossier_queue_items_key_unique" ON "dossier_queue_items" USING btree ("dossier_id","key");
