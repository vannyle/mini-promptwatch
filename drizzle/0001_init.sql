CREATE TYPE "public"."as_of" AS ENUM('current', 'past');--> statement-breakpoint
CREATE TYPE "public"."batch_trigger" AS ENUM('manual', 'scheduled');--> statement-breakpoint
CREATE TYPE "public"."claim_topic" AS ENUM('pricing', 'plans_limits', 'features', 'integrations', 'performance', 'security_compliance', 'company', 'support', 'other');--> statement-breakpoint
CREATE TYPE "public"."fetch_status" AS ENUM('pending', 'ok', 'http_error', 'blocked', 'timeout', 'not_html', 'too_large', 'robots_disallowed', 'error');--> statement-breakpoint
CREATE TYPE "public"."hint" AS ENUM('toward_true', 'toward_false', 'none');--> statement-breakpoint
CREATE TYPE "public"."job_kind" AS ENUM('run_prompts', 'extract_claims', 'group_claims', 'crawl_pages', 'judge_claims', 'full_pipeline');--> statement-breakpoint
CREATE TYPE "public"."job_status" AS ENUM('queued', 'running', 'done', 'error');--> statement-breakpoint
CREATE TYPE "public"."leaning" AS ENUM('leans_confirmed', 'leans_conflicting');--> statement-breakpoint
CREATE TYPE "public"."llm_purpose" AS ENUM('answer', 'extract', 'group', 'judge', 'embed');--> statement-breakpoint
CREATE TYPE "public"."mark" AS ENUM('accurate', 'inaccurate');--> statement-breakpoint
CREATE TYPE "public"."match_method" AS ENUM('exact', 'normalized', 'repaired');--> statement-breakpoint
CREATE TYPE "public"."outcome" AS ENUM('confirmed', 'conflicting', 'inconclusive');--> statement-breakpoint
CREATE TYPE "public"."page_origin" AS ENUM('sitemap', 'seed', 'claim', 'citation', 'manual');--> statement-breakpoint
CREATE TYPE "public"."page_type" AS ENUM('pricing', 'legal', 'docs', 'faq', 'product', 'blog', 'changelog', 'other');--> statement-breakpoint
CREATE TYPE "public"."polarity" AS ENUM('affirms', 'denies');--> statement-breakpoint
CREATE TYPE "public"."provider" AS ENUM('openai', 'anthropic', 'google', 'perplexity');--> statement-breakpoint
CREATE TYPE "public"."run_status" AS ENUM('pending', 'ok', 'error');--> statement-breakpoint
CREATE TYPE "public"."source_verdict" AS ENUM('supports', 'contradicts', 'mixed', 'nothing_relevant');--> statement-breakpoint
CREATE TYPE "public"."stance" AS ENUM('supports', 'contradicts', 'related');--> statement-breakpoint
CREATE TABLE "checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"proposition_id" uuid NOT NULL,
	"model" text NOT NULL,
	"prompt_version" text NOT NULL,
	"outcome" "outcome",
	"leaning" "leaning",
	"brand_inconsistent" boolean DEFAULT false NOT NULL,
	"deciding_page_id" uuid,
	"explanation" text,
	"quotes_proposed" integer DEFAULT 0 NOT NULL,
	"quotes_rejected" integer DEFAULT 0 NOT NULL,
	"cost_usd" numeric(12, 6),
	"error" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "claim_mentions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"claim_id" uuid,
	"run_id" uuid NOT NULL,
	"statement" text NOT NULL,
	"topic" "claim_topic" NOT NULL,
	"attribute" text NOT NULL,
	"value" text,
	"polarity" "polarity" NOT NULL,
	"time_qualifier" text,
	"answer_span" text NOT NULL,
	"span_start" integer NOT NULL,
	"span_end" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "claims" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"proposition_id" uuid NOT NULL,
	"polarity" "polarity" NOT NULL,
	"canonical_text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "evidence_quotes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"check_id" uuid NOT NULL,
	"page_id" uuid NOT NULL,
	"quote" text NOT NULL,
	"start_offset" integer NOT NULL,
	"end_offset" integer NOT NULL,
	"stance" "stance" NOT NULL,
	"hint" "hint" DEFAULT 'none' NOT NULL,
	"as_of" "as_of" NOT NULL,
	"explanation" text NOT NULL,
	"match_method" "match_method" NOT NULL,
	"model_quote" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"kind" "job_kind" NOT NULL,
	"status" "job_status" DEFAULT 'queued' NOT NULL,
	"progress_done" integer DEFAULT 0 NOT NULL,
	"progress_total" integer DEFAULT 0 NOT NULL,
	"message" text,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "llm_calls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid,
	"purpose" "llm_purpose" NOT NULL,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"web_search_calls" integer DEFAULT 0 NOT NULL,
	"cost_usd" numeric(12, 6),
	"ref_type" text,
	"ref_id" uuid,
	"ok" boolean NOT NULL,
	"error" text,
	"latency_ms" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "page_chunks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"page_id" uuid NOT NULL,
	"idx" integer NOT NULL,
	"text" text NOT NULL,
	"start_offset" integer NOT NULL,
	"end_offset" integer NOT NULL,
	"tsv" "tsvector" GENERATED ALWAYS AS (to_tsvector('english', text)) STORED
);
--> statement-breakpoint
CREATE TABLE "page_flags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"check_id" uuid NOT NULL,
	"page_id" uuid NOT NULL,
	"quote_id" uuid NOT NULL,
	"authoritative_quote_id" uuid,
	"reason" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"url" text NOT NULL,
	"final_url" text,
	"origin" "page_origin" NOT NULL,
	"is_brand" boolean NOT NULL,
	"fetch_status" "fetch_status" DEFAULT 'pending' NOT NULL,
	"fetch_error" text,
	"http_status" integer,
	"etag" text,
	"title" text,
	"text" text,
	"text_hash" text,
	"probably_client_rendered" boolean DEFAULT false NOT NULL,
	"fetched_at" timestamp with time zone,
	"last_modified" timestamp with time zone,
	"sitemap_lastmod" timestamp with time zone,
	"published_at" timestamp with time zone,
	"modified_at" timestamp with time zone,
	"page_type" "page_type" DEFAULT 'other' NOT NULL,
	"tier" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "projects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"website_url" text NOT NULL,
	"brand_domains" text[] DEFAULT '{}'::text[] NOT NULL,
	"aliases" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"competitors" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"seed_urls" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prompts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "propositions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"statement" text NOT NULL,
	"topic" "claim_topic" NOT NULL,
	"attribute" text NOT NULL,
	"value" text,
	"embedding" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "run_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"trigger" "batch_trigger" DEFAULT 'manual' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "run_mentions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"entity" text NOT NULL,
	"is_brand" boolean NOT NULL,
	"count" integer NOT NULL,
	"first_offset" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"batch_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"prompt_id" uuid,
	"prompt_text" text NOT NULL,
	"provider" "provider" NOT NULL,
	"model" text NOT NULL,
	"status" "run_status" DEFAULT 'pending' NOT NULL,
	"error" text,
	"answer_text" text,
	"citations" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"web_search_used" boolean DEFAULT false NOT NULL,
	"latency_ms" integer,
	"cost_usd" numeric(12, 6),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "source_verdicts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"check_id" uuid NOT NULL,
	"page_id" uuid NOT NULL,
	"verdict" "source_verdict" NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_marks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"claim_id" uuid NOT NULL,
	"mark" "mark" NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_marks_claim_id_unique" UNIQUE("claim_id")
);
--> statement-breakpoint
ALTER TABLE "checks" ADD CONSTRAINT "checks_proposition_id_propositions_id_fk" FOREIGN KEY ("proposition_id") REFERENCES "public"."propositions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checks" ADD CONSTRAINT "checks_deciding_page_id_pages_id_fk" FOREIGN KEY ("deciding_page_id") REFERENCES "public"."pages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_mentions" ADD CONSTRAINT "claim_mentions_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_mentions" ADD CONSTRAINT "claim_mentions_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claims" ADD CONSTRAINT "claims_proposition_id_propositions_id_fk" FOREIGN KEY ("proposition_id") REFERENCES "public"."propositions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_quotes" ADD CONSTRAINT "evidence_quotes_check_id_checks_id_fk" FOREIGN KEY ("check_id") REFERENCES "public"."checks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_quotes" ADD CONSTRAINT "evidence_quotes_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "llm_calls" ADD CONSTRAINT "llm_calls_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_chunks" ADD CONSTRAINT "page_chunks_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_flags" ADD CONSTRAINT "page_flags_check_id_checks_id_fk" FOREIGN KEY ("check_id") REFERENCES "public"."checks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_flags" ADD CONSTRAINT "page_flags_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_flags" ADD CONSTRAINT "page_flags_quote_id_evidence_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."evidence_quotes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_flags" ADD CONSTRAINT "page_flags_authoritative_quote_id_evidence_quotes_id_fk" FOREIGN KEY ("authoritative_quote_id") REFERENCES "public"."evidence_quotes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pages" ADD CONSTRAINT "pages_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prompts" ADD CONSTRAINT "prompts_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "propositions" ADD CONSTRAINT "propositions_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run_batches" ADD CONSTRAINT "run_batches_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run_mentions" ADD CONSTRAINT "run_mentions_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_batch_id_run_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."run_batches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_prompt_id_prompts_id_fk" FOREIGN KEY ("prompt_id") REFERENCES "public"."prompts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_verdicts" ADD CONSTRAINT "source_verdicts_check_id_checks_id_fk" FOREIGN KEY ("check_id") REFERENCES "public"."checks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_verdicts" ADD CONSTRAINT "source_verdicts_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_marks" ADD CONSTRAINT "user_marks_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "checks_prop_idx" ON "checks" USING btree ("proposition_id","started_at");--> statement-breakpoint
CREATE INDEX "claim_mentions_claim_idx" ON "claim_mentions" USING btree ("claim_id");--> statement-breakpoint
CREATE INDEX "claim_mentions_run_idx" ON "claim_mentions" USING btree ("run_id");--> statement-breakpoint
CREATE UNIQUE INDEX "claims_prop_polarity_uq" ON "claims" USING btree ("proposition_id","polarity");--> statement-breakpoint
CREATE INDEX "evidence_quotes_check_idx" ON "evidence_quotes" USING btree ("check_id");--> statement-breakpoint
CREATE INDEX "evidence_quotes_page_idx" ON "evidence_quotes" USING btree ("page_id");--> statement-breakpoint
CREATE INDEX "jobs_project_idx" ON "jobs" USING btree ("project_id","created_at");--> statement-breakpoint
CREATE INDEX "llm_calls_ref_idx" ON "llm_calls" USING btree ("ref_type","ref_id");--> statement-breakpoint
CREATE INDEX "llm_calls_project_idx" ON "llm_calls" USING btree ("project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "page_chunks_page_idx_uq" ON "page_chunks" USING btree ("page_id","idx");--> statement-breakpoint
CREATE INDEX "page_chunks_tsv_idx" ON "page_chunks" USING gin ("tsv");--> statement-breakpoint
CREATE INDEX "page_flags_page_idx" ON "page_flags" USING btree ("page_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pages_project_url_uq" ON "pages" USING btree ("project_id","url");--> statement-breakpoint
CREATE INDEX "prompts_project_idx" ON "prompts" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "propositions_project_idx" ON "propositions" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "propositions_statement_trgm" ON "propositions" USING gin ("statement" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "run_batches_project_idx" ON "run_batches" USING btree ("project_id","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "run_mentions_run_entity_uq" ON "run_mentions" USING btree ("run_id","entity");--> statement-breakpoint
CREATE INDEX "runs_batch_idx" ON "runs" USING btree ("batch_id");--> statement-breakpoint
CREATE INDEX "runs_project_idx" ON "runs" USING btree ("project_id","created_at");--> statement-breakpoint
CREATE INDEX "runs_prompt_idx" ON "runs" USING btree ("prompt_id");--> statement-breakpoint
CREATE UNIQUE INDEX "source_verdicts_check_page_uq" ON "source_verdicts" USING btree ("check_id","page_id");