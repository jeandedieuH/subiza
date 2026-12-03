CREATE TABLE "kb_sources" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"type" text NOT NULL,
	"name" text NOT NULL,
	"config_encrypted" text NOT NULL,
	"sync_status" text DEFAULT 'idle' NOT NULL,
	"last_synced_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kb_collections" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"parent_id" uuid,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"visibility" text DEFAULT 'public' NOT NULL,
	"locale" text DEFAULT 'en' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kb_articles" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"collection_id" uuid NOT NULL,
	"source_id" uuid,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"content_markdown" text NOT NULL,
	"compiled_html_cache" text,
	"content_hash" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"locale" text DEFAULT 'en' NOT NULL,
	"git_source_path" text,
	"source_url" text,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kb_chunks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"article_id" uuid NOT NULL,
	"chunk_index" integer NOT NULL,
	"heading_path" text,
	"content_text" text NOT NULL,
	"token_count" integer NOT NULL,
	"search_tsv" tsvector GENERATED ALWAYS AS (to_tsvector('english', coalesce(heading_path, '') || ' ' || content_text)) STORED,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kb_chunk_embeddings" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"chunk_id" uuid NOT NULL,
	"model_id" text NOT NULL,
	"dimensions" integer NOT NULL,
	"embedding" halfvec NOT NULL,
	"is_active" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kb_reindex_jobs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"target_model_id" text NOT NULL,
	"target_dimensions" integer NOT NULL,
	"target_config_encrypted" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"total_chunks" integer DEFAULT 0 NOT NULL,
	"processed_chunks" integer DEFAULT 0 NOT NULL,
	"metadata_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "kb_collections" ADD CONSTRAINT "kb_collections_parent_id_kb_collections_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."kb_collections"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "kb_sources" ADD CONSTRAINT "kb_sources_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "kb_collections" ADD CONSTRAINT "kb_collections_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "kb_articles" ADD CONSTRAINT "kb_articles_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "kb_articles" ADD CONSTRAINT "kb_articles_collection_id_kb_collections_id_fk" FOREIGN KEY ("collection_id") REFERENCES "public"."kb_collections"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "kb_articles" ADD CONSTRAINT "kb_articles_source_id_kb_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."kb_sources"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "kb_chunks" ADD CONSTRAINT "kb_chunks_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "kb_chunks" ADD CONSTRAINT "kb_chunks_article_id_kb_articles_id_fk" FOREIGN KEY ("article_id") REFERENCES "public"."kb_articles"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "kb_chunk_embeddings" ADD CONSTRAINT "kb_chunk_embeddings_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "kb_chunk_embeddings" ADD CONSTRAINT "kb_chunk_embeddings_chunk_id_kb_chunks_id_fk" FOREIGN KEY ("chunk_id") REFERENCES "public"."kb_chunks"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "kb_reindex_jobs" ADD CONSTRAINT "kb_reindex_jobs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "kb_sources_workspace_type_idx" ON "kb_sources" USING btree ("workspace_id","type");
--> statement-breakpoint
CREATE INDEX "kb_sources_workspace_status_idx" ON "kb_sources" USING btree ("workspace_id","sync_status");
--> statement-breakpoint
CREATE UNIQUE INDEX "kb_collections_workspace_slug_uidx" ON "kb_collections" USING btree ("workspace_id","slug");
--> statement-breakpoint
CREATE INDEX "kb_collections_workspace_parent_sort_idx" ON "kb_collections" USING btree ("workspace_id","parent_id","sort_order");
--> statement-breakpoint
CREATE UNIQUE INDEX "kb_articles_workspace_collection_slug_uidx" ON "kb_articles" USING btree ("workspace_id","collection_id","slug");
--> statement-breakpoint
CREATE INDEX "kb_articles_workspace_status_updated_idx" ON "kb_articles" USING btree ("workspace_id","status","updated_at");
--> statement-breakpoint
CREATE INDEX "kb_articles_workspace_source_idx" ON "kb_articles" USING btree ("workspace_id","source_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "kb_articles_workspace_git_path_uidx" ON "kb_articles" USING btree ("workspace_id","source_id","git_source_path");
--> statement-breakpoint
CREATE UNIQUE INDEX "kb_chunks_workspace_article_index_uidx" ON "kb_chunks" USING btree ("workspace_id","article_id","chunk_index");
--> statement-breakpoint
CREATE INDEX "kb_chunks_workspace_article_idx" ON "kb_chunks" USING btree ("workspace_id","article_id");
--> statement-breakpoint
CREATE INDEX "kb_chunks_search_tsv_idx" ON "kb_chunks" USING gin ("search_tsv");
--> statement-breakpoint
CREATE INDEX "kb_chunks_content_trgm_idx" ON "kb_chunks" USING gin ("content_text" gin_trgm_ops);
--> statement-breakpoint
CREATE UNIQUE INDEX "kb_chunk_embeddings_workspace_chunk_model_uidx" ON "kb_chunk_embeddings" USING btree ("workspace_id","chunk_id","model_id");
--> statement-breakpoint
CREATE INDEX "kb_chunk_embeddings_workspace_model_active_idx" ON "kb_chunk_embeddings" USING btree ("workspace_id","model_id","is_active");
--> statement-breakpoint
CREATE INDEX "kb_chunk_embeddings_hnsw_768" ON "kb_chunk_embeddings" USING hnsw ((embedding::halfvec(768)) halfvec_cosine_ops) WHERE is_active = true AND dimensions = 768;
--> statement-breakpoint
CREATE INDEX "kb_chunk_embeddings_hnsw_1024" ON "kb_chunk_embeddings" USING hnsw ((embedding::halfvec(1024)) halfvec_cosine_ops) WHERE is_active = true AND dimensions = 1024;
--> statement-breakpoint
CREATE INDEX "kb_chunk_embeddings_hnsw_1536" ON "kb_chunk_embeddings" USING hnsw ((embedding::halfvec(1536)) halfvec_cosine_ops) WHERE is_active = true AND dimensions = 1536;
--> statement-breakpoint
CREATE INDEX "kb_chunk_embeddings_hnsw_3072" ON "kb_chunk_embeddings" USING hnsw ((embedding::halfvec(3072)) halfvec_cosine_ops) WHERE is_active = true AND dimensions = 3072;
--> statement-breakpoint
CREATE INDEX "kb_reindex_jobs_workspace_status_idx" ON "kb_reindex_jobs" USING btree ("workspace_id","status");
--> statement-breakpoint
CREATE INDEX "kb_reindex_jobs_workspace_created_idx" ON "kb_reindex_jobs" USING btree ("workspace_id","created_at");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "kb_sources", "kb_collections", "kb_articles", "kb_chunks", "kb_chunk_embeddings", "kb_reindex_jobs" TO subiza_app;
--> statement-breakpoint
ALTER TABLE "kb_sources" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "kb_sources" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY kb_sources_isolation ON "kb_sources"
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "kb_collections" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "kb_collections" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY kb_collections_isolation ON "kb_collections"
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "kb_articles" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "kb_articles" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY kb_articles_isolation ON "kb_articles"
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "kb_chunks" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "kb_chunks" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY kb_chunks_isolation ON "kb_chunks"
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "kb_chunk_embeddings" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "kb_chunk_embeddings" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY kb_chunk_embeddings_isolation ON "kb_chunk_embeddings"
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "kb_reindex_jobs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "kb_reindex_jobs" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY kb_reindex_jobs_isolation ON "kb_reindex_jobs"
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
