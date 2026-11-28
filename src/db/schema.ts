import { sql } from "drizzle-orm";
import {
  boolean,
  customType,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/* ------------------------------------------------------------------ */
/* Enums                                                               */
/* ------------------------------------------------------------------ */

export const providerEnum = pgEnum("provider", ["openai", "anthropic", "google", "perplexity"]);
export const runStatusEnum = pgEnum("run_status", ["pending", "ok", "error"]);
export const batchTriggerEnum = pgEnum("batch_trigger", ["manual", "scheduled"]);
export const claimTopicEnum = pgEnum("claim_topic", [
  "pricing",
  "plans_limits",
  "features",
  "integrations",
  "performance",
  "security_compliance",
  "company",
  "support",
  "other",
]);
export const polarityEnum = pgEnum("polarity", ["affirms", "denies"]);
export const pageOriginEnum = pgEnum("page_origin", ["sitemap", "seed", "claim", "citation", "manual"]);
export const fetchStatusEnum = pgEnum("fetch_status", [
  "pending",
  "ok",
  "http_error",
  "blocked",
  "timeout",
  "not_html",
  "too_large",
  "robots_disallowed",
  "error",
]);
export const pageTypeEnum = pgEnum("page_type", [
  "pricing",
  "legal",
  "docs",
  "faq",
  "product",
  "blog",
  "changelog",
  "other",
]);
export const stanceEnum = pgEnum("stance", ["supports", "contradicts", "related"]);
/** What a prompt measures: discovery prompts never name the brand; the others give the fact check claims. */
export const promptGroupEnum = pgEnum("prompt_group", ["discovery", "comparison", "alternatives", "pricing", "features"]);
export const hintEnum = pgEnum("hint", ["toward_true", "toward_false", "none"]);
export const asOfEnum = pgEnum("as_of", ["current", "past"]);
export const matchMethodEnum = pgEnum("match_method", ["exact", "normalized", "repaired"]);
export const sourceVerdictEnum = pgEnum("source_verdict", [
  "supports",
  "contradicts",
  "mixed",
  "nothing_relevant",
]);
export const outcomeEnum = pgEnum("outcome", ["confirmed", "conflicting", "inconclusive"]);
export const leaningEnum = pgEnum("leaning", ["leans_confirmed", "leans_conflicting"]);
export const markEnum = pgEnum("mark", ["accurate", "inaccurate"]);
export const llmPurposeEnum = pgEnum("llm_purpose", ["answer", "extract", "group", "judge", "embed"]);
export const jobKindEnum = pgEnum("job_kind", [
  "run_prompts",
  "extract_claims",
  "group_claims",
  "crawl_pages",
  "judge_claims",
  "full_pipeline",
]);
export const jobStatusEnum = pgEnum("job_status", ["queued", "running", "done", "error"]);

/* ------------------------------------------------------------------ */
/* Custom types                                                        */
/* ------------------------------------------------------------------ */

const tsvector = customType<{ data: string }>({
  dataType() {
    return "tsvector";
  },
});

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
};

export type Alias = { text: string; caseSensitive: boolean };
export type Competitor = { name: string; domain?: string; aliases: Alias[] };
export type Citation = { url: string; title?: string };
export type TokenUsage = { inputTokens: number; outputTokens: number; webSearchCalls?: number };

/* ------------------------------------------------------------------ */
/* Tracker                                                             */
/* ------------------------------------------------------------------ */

export const projects = pgTable("projects", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  websiteUrl: text("website_url").notNull(),
  /** Hostnames that count as "the brand's own site", e.g. ["neon.com", "neon.tech"]. */
  brandDomains: text("brand_domains").array().notNull().default(sql`'{}'::text[]`),
  aliases: jsonb("aliases").$type<Alias[]>().notNull().default([]),
  competitors: jsonb("competitors").$type<Competitor[]>().notNull().default([]),
  /** The market in a few words ("transactional email API"), used to suggest discovery prompts. */
  category: text("category"),
  /** URLs always fetched as evidence, in addition to sitemap picks. */
  seedUrls: text("seed_urls").array().notNull().default(sql`'{}'::text[]`),
  ...timestamps,
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const prompts = pgTable(
  "prompts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    group: promptGroupEnum("group"),
    ...timestamps,
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("prompts_project_idx").on(t.projectId)],
);

export const runBatches = pgTable(
  "run_batches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    trigger: batchTriggerEnum("trigger").notNull().default("manual"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [index("run_batches_project_idx").on(t.projectId, t.startedAt)],
);

/** One row per prompt × model call, including failures. */
export const runs = pgTable(
  "runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    batchId: uuid("batch_id")
      .notNull()
      .references(() => runBatches.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    /** Nullable: deleting a prompt keeps its history (prompt_text is a snapshot). */
    promptId: uuid("prompt_id").references(() => prompts.id, { onDelete: "set null" }),
    promptText: text("prompt_text").notNull(),
    provider: providerEnum("provider").notNull(),
    model: text("model").notNull(),
    status: runStatusEnum("status").notNull().default("pending"),
    error: text("error"),
    answerText: text("answer_text"),
    citations: jsonb("citations").$type<Citation[]>().notNull().default([]),
    webSearchUsed: boolean("web_search_used").notNull().default(false),
    latencyMs: integer("latency_ms"),
    costUsd: numeric("cost_usd", { precision: 12, scale: 6, mode: "number" }),
    ...timestamps,
  },
  (t) => [
    index("runs_batch_idx").on(t.batchId),
    index("runs_project_idx").on(t.projectId, t.createdAt),
    index("runs_prompt_idx").on(t.promptId),
  ],
);

export const runMentions = pgTable(
  "run_mentions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    runId: uuid("run_id")
      .notNull()
      .references(() => runs.id, { onDelete: "cascade" }),
    entity: text("entity").notNull(),
    isBrand: boolean("is_brand").notNull(),
    count: integer("count").notNull(),
    firstOffset: integer("first_offset").notNull(),
  },
  (t) => [uniqueIndex("run_mentions_run_entity_uq").on(t.runId, t.entity)],
);

/* ------------------------------------------------------------------ */
/* Claims                                                              */
/* ------------------------------------------------------------------ */

/** The neutral, affirmative statement that gets fact-checked. */
export const propositions = pgTable(
  "propositions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    statement: text("statement").notNull(),
    topic: claimTopicEnum("topic").notNull(),
    attribute: text("attribute").notNull(),
    value: text("value"),
    embedding: jsonb("embedding").$type<number[]>(),
    ...timestamps,
  },
  (t) => [
    index("propositions_project_idx").on(t.projectId),
    index("propositions_statement_trgm").using("gin", sql`${t.statement} gin_trgm_ops`),
  ],
);

/** A proposition asserted (affirms) or negated (denies). "Has no free plan" = denies "has a free plan". */
export const claims = pgTable(
  "claims",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    propositionId: uuid("proposition_id")
      .notNull()
      .references(() => propositions.id, { onDelete: "cascade" }),
    polarity: polarityEnum("polarity").notNull(),
    canonicalText: text("canonical_text").notNull(),
    ...timestamps,
  },
  (t) => [uniqueIndex("claims_prop_polarity_uq").on(t.propositionId, t.polarity)],
);

/** One answer making one claim. The accuracy score counts these. */
export const claimMentions = pgTable(
  "claim_mentions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    claimId: uuid("claim_id").references(() => claims.id, { onDelete: "set null" }),
    runId: uuid("run_id")
      .notNull()
      .references(() => runs.id, { onDelete: "cascade" }),
    statement: text("statement").notNull(),
    topic: claimTopicEnum("topic").notNull(),
    attribute: text("attribute").notNull(),
    value: text("value"),
    polarity: polarityEnum("polarity").notNull(),
    timeQualifier: text("time_qualifier"),
    answerSpan: text("answer_span").notNull(),
    spanStart: integer("span_start").notNull(),
    spanEnd: integer("span_end").notNull(),
    ...timestamps,
  },
  (t) => [index("claim_mentions_claim_idx").on(t.claimId), index("claim_mentions_run_idx").on(t.runId)],
);

export const userMarks = pgTable("user_marks", {
  id: uuid("id").primaryKey().defaultRandom(),
  claimId: uuid("claim_id")
    .notNull()
    .unique()
    .references(() => claims.id, { onDelete: "cascade" }),
  mark: markEnum("mark").notNull(),
  note: text("note"),
  ...timestamps,
});

/* ------------------------------------------------------------------ */
/* Evidence                                                            */
/* ------------------------------------------------------------------ */

export const pages = pgTable(
  "pages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    finalUrl: text("final_url"),
    origin: pageOriginEnum("origin").notNull(),
    isBrand: boolean("is_brand").notNull(),
    fetchStatus: fetchStatusEnum("fetch_status").notNull().default("pending"),
    fetchError: text("fetch_error"),
    httpStatus: integer("http_status"),
    etag: text("etag"),
    title: text("title"),
    /** Plain text extracted from the HTML. Every quote offset refers to this string. */
    text: text("text"),
    textHash: text("text_hash"),
    probablyClientRendered: boolean("probably_client_rendered").notNull().default(false),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }),
    lastModified: timestamp("last_modified", { withTimezone: true }),
    sitemapLastmod: timestamp("sitemap_lastmod", { withTimezone: true }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    modifiedAt: timestamp("modified_at", { withTimezone: true }),
    pageType: pageTypeEnum("page_type").notNull().default("other"),
    /** 1 = most authoritative. Null for third-party pages. */
    tier: integer("tier"),
    ...timestamps,
  },
  (t) => [uniqueIndex("pages_project_url_uq").on(t.projectId, t.url)],
);

export const pageChunks = pgTable(
  "page_chunks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pageId: uuid("page_id")
      .notNull()
      .references(() => pages.id, { onDelete: "cascade" }),
    idx: integer("idx").notNull(),
    text: text("text").notNull(),
    startOffset: integer("start_offset").notNull(),
    endOffset: integer("end_offset").notNull(),
    tsv: tsvector("tsv").generatedAlwaysAs(sql`to_tsvector('english', text)`),
  },
  (t) => [
    uniqueIndex("page_chunks_page_idx_uq").on(t.pageId, t.idx),
    index("page_chunks_tsv_idx").using("gin", t.tsv),
  ],
);

/* ------------------------------------------------------------------ */
/* Checks and verdicts                                                 */
/* ------------------------------------------------------------------ */

/** One fact-check run for one proposition. Keeping all rows gives check history. */
export const checks = pgTable(
  "checks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    propositionId: uuid("proposition_id")
      .notNull()
      .references(() => propositions.id, { onDelete: "cascade" }),
    model: text("model").notNull(),
    promptVersion: text("prompt_version").notNull(),
    /** Outcome for the affirmative proposition. Claims with polarity "denies" invert it. */
    outcome: outcomeEnum("outcome"),
    leaning: leaningEnum("leaning"),
    brandInconsistent: boolean("brand_inconsistent").notNull().default(false),
    decidingPageId: uuid("deciding_page_id").references(() => pages.id, { onDelete: "set null" }),
    explanation: text("explanation"),
    quotesProposed: integer("quotes_proposed").notNull().default(0),
    quotesRejected: integer("quotes_rejected").notNull().default(0),
    costUsd: numeric("cost_usd", { precision: 12, scale: 6, mode: "number" }),
    error: text("error"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [index("checks_prop_idx").on(t.propositionId, t.startedAt)],
);

export const evidenceQuotes = pgTable(
  "evidence_quotes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    checkId: uuid("check_id")
      .notNull()
      .references(() => checks.id, { onDelete: "cascade" }),
    pageId: uuid("page_id")
      .notNull()
      .references(() => pages.id, { onDelete: "cascade" }),
    /** Always pages.text.slice(start_offset, end_offset). */
    quote: text("quote").notNull(),
    startOffset: integer("start_offset").notNull(),
    endOffset: integer("end_offset").notNull(),
    stance: stanceEnum("stance").notNull(),
    hint: hintEnum("hint").notNull().default("none"),
    asOf: asOfEnum("as_of").notNull(),
    explanation: text("explanation").notNull(),
    matchMethod: matchMethodEnum("match_method").notNull(),
    modelQuote: text("model_quote").notNull(),
  },
  (t) => [index("evidence_quotes_check_idx").on(t.checkId), index("evidence_quotes_page_idx").on(t.pageId)],
);

export const sourceVerdicts = pgTable(
  "source_verdicts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    checkId: uuid("check_id")
      .notNull()
      .references(() => checks.id, { onDelete: "cascade" }),
    pageId: uuid("page_id")
      .notNull()
      .references(() => pages.id, { onDelete: "cascade" }),
    verdict: sourceVerdictEnum("verdict").notNull(),
  },
  (t) => [uniqueIndex("source_verdicts_check_page_uq").on(t.checkId, t.pageId)],
);

/** "Needs update": a brand page that states something the established truth contradicts. */
export const pageFlags = pgTable(
  "page_flags",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    checkId: uuid("check_id")
      .notNull()
      .references(() => checks.id, { onDelete: "cascade" }),
    pageId: uuid("page_id")
      .notNull()
      .references(() => pages.id, { onDelete: "cascade" }),
    quoteId: uuid("quote_id")
      .notNull()
      .references(() => evidenceQuotes.id, { onDelete: "cascade" }),
    authoritativeQuoteId: uuid("authoritative_quote_id").references(() => evidenceQuotes.id, {
      onDelete: "set null",
    }),
    reason: text("reason").notNull(),
  },
  (t) => [index("page_flags_page_idx").on(t.pageId)],
);

/* ------------------------------------------------------------------ */
/* Bookkeeping                                                         */
/* ------------------------------------------------------------------ */

export const llmCalls = pgTable(
  "llm_calls",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }),
    purpose: llmPurposeEnum("purpose").notNull(),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    webSearchCalls: integer("web_search_calls").notNull().default(0),
    costUsd: numeric("cost_usd", { precision: 12, scale: 6, mode: "number" }),
    refType: text("ref_type"),
    refId: uuid("ref_id"),
    ok: boolean("ok").notNull(),
    error: text("error"),
    latencyMs: integer("latency_ms"),
    ...timestamps,
  },
  (t) => [index("llm_calls_ref_idx").on(t.refType, t.refId), index("llm_calls_project_idx").on(t.projectId)],
);

export const jobs = pgTable(
  "jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    kind: jobKindEnum("kind").notNull(),
    status: jobStatusEnum("status").notNull().default("queued"),
    progressDone: integer("progress_done").notNull().default(0),
    progressTotal: integer("progress_total").notNull().default(0),
    message: text("message"),
    error: text("error"),
    ...timestamps,
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [
    index("jobs_project_idx").on(t.projectId, t.createdAt),
    // One active job per project, enforced by the database: two tabs, or the scheduler and a
    // click at the same moment, can't start two pipelines.
    uniqueIndex("jobs_one_active_per_project").on(t.projectId).where(sql`${t.status} in ('queued', 'running')`),
  ],
);

/**
 * Website logos for project and competitor tiles, fetched once per domain and served from
 * here (the browser never contacts the brand's site). `data` is base64; null with a
 * `fetchedAt` means "no usable icon", so it isn't fetched again for a while.
 */
export const siteIcons = pgTable("site_icons", {
  domain: text("domain").primaryKey(),
  contentType: text("content_type"),
  data: text("data"),
  sourceUrl: text("source_url"),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
});
