import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fakeResolver } from "../helpers/fake-llm";

/**
 * End to end with no keys and no internet: a fake model and a local brand site.
 * Needs a Postgres database: set TEST_DATABASE_URL (it is migrated and its tables are
 * truncated). Skipped when TEST_DATABASE_URL is not set.
 */

const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;

const SITE: Record<string, { type: string; body: string }> = {
  "/robots.txt": { type: "text/plain", body: "User-agent: *\nDisallow: /private/\nSitemap: {origin}/sitemap.xml\n" },
  "/sitemap.xml": {
    type: "application/xml",
    body: `<?xml version="1.0"?><urlset>
      <url><loc>{origin}/pricing</loc><lastmod>2026-10-01</lastmod></url>
      <url><loc>{origin}/faq</loc></url>
      <url><loc>{origin}/docs/branching</loc></url>
      <url><loc>{origin}/blog/launch-price-change</loc></url>
      <url><loc>{origin}/private/secret-pricing</loc></url>
      <url><loc>{origin}/careers</loc></url>
    </urlset>`,
  },
  "/": { type: "text/html", body: "<html><body><main><h1>Neon</h1><p>Serverless Postgres with branching, autoscaling and a generous free plan for every developer.</p></main></body></html>" },
  "/pricing": {
    type: "text/html",
    body: `<html><head><title>Pricing</title><meta property="article:modified_time" content="2026-10-01"></head><body><main>
      <h1>Pricing</h1><table><tr><th>Plan</th><th>Storage</th><th>Price</th></tr>
      <tr><td>Free</td><td>0.5 GB</td><td>$0</td></tr><tr><td>Launch</td><td>10 GB</td><td>$5 / month</td></tr></table>
      <p>All plans include point-in-time restore and database branching for every project you create.</p></main></body></html>`,
  },
  "/faq": {
    type: "text/html",
    body: "<html><body><main><h1>FAQ</h1><p>How much is Launch? The Launch plan costs $19 per month. You can cancel any time from the console settings page.</p></main></body></html>",
  },
  "/docs/branching": {
    type: "text/html",
    body: "<html><body><main><h1>Branching</h1><p>Neon supports instant database branching. A branch is a copy-on-write clone of your data that you can create in about a second.</p></main></body></html>",
  },
  "/blog/launch-price-change": {
    type: "text/html",
    body: `<html><head><meta property="article:published_time" content="2025-08-01"></head><body><main><h1>New prices</h1><p>Previously, the Launch plan cost $19 per month. From today Launch starts at $5 per month with usage-based compute billing.</p></main></body></html>`,
  },
  "/private/secret-pricing": { type: "text/html", body: "<html><body>should never be fetched</body></html>" },
};

let server: Server;
let origin = "";

d("pipeline (fake model, local site)", () => {
  // Modules are imported after DATABASE_URL points at the test database.
  let mods: {
    db: typeof import("@/db/client");
    runPrompts: typeof import("@/pipeline/run-prompts");
    extract: typeof import("@/pipeline/extract-claims");
    group: typeof import("@/pipeline/group-claims");
    crawl: typeof import("@/pipeline/crawl-pages");
    judge: typeof import("@/pipeline/judge-claims");
    models: typeof import("@/lib/llm/models");
    queries: typeof import("@/lib/queries");
  };
  let projectId = "";

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.JUDGE_MODEL = "anthropic:claude-sonnet-5-5";
    // The fake model has no rate limits: don't inherit request pacing from a developer's .env.
    process.env.PROVIDER_RPM = "";
    server = createServer((req, res) => {
      const page = SITE[(req.url ?? "/").split("?")[0]];
      if (!page) {
        res.writeHead(404).end("not found");
        return;
      }
      res.writeHead(200, { "content-type": page.type }).end(page.body.replaceAll("{origin}", origin));
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    const postgres = (await import("postgres")).default;
    const client = postgres(url!, { max: 1, onnotice: () => {} });
    await migrate(drizzle(client), { migrationsFolder: "drizzle" });
    await client.unsafe("truncate projects, llm_calls cascade");
    await client.end();

    mods = {
      db: await import("@/db/client"),
      runPrompts: await import("@/pipeline/run-prompts"),
      extract: await import("@/pipeline/extract-claims"),
      group: await import("@/pipeline/group-claims"),
      crawl: await import("@/pipeline/crawl-pages"),
      judge: await import("@/pipeline/judge-claims"),
      models: await import("@/lib/llm/models"),
      queries: await import("@/lib/queries"),
    };
    mods.models.setModelResolver(
      fakeResolver({
        answer:
          "Neon is a serverless Postgres platform. Neon has a free plan with 0.5 GB of storage. The Launch plan costs $19 per month. Neon supports database branching. Supabase is an alternative. Some people like neon lights.",
        failProviders: ["google"],
      }),
    );
    const { db, schema } = mods.db;
    const [p] = await db()
      .insert(schema.projects)
      .values({
        name: "Neon",
        websiteUrl: origin,
        brandDomains: ["127.0.0.1"],
        aliases: [{ text: "Neon", caseSensitive: true }],
        competitors: [{ name: "Supabase", domain: "supabase.com", aliases: [] }],
      })
      .returning();
    projectId = p.id;
    await db()
      .insert(schema.prompts)
      .values([
        { projectId, text: "What is the best serverless Postgres?" },
        { projectId, text: "How much does Neon cost?" },
      ]);
  });

  afterAll(async () => {
    mods?.models.setModelResolver(null);
    await new Promise((r) => server?.close(r));
  });

  it("runs every prompt on every model and keeps the others when one fails", async () => {
    const r = await mods.runPrompts.runPrompts(projectId, {
      models: [
        { provider: "openai", model: "gpt-test" },
        { provider: "anthropic", model: "claude-sonnet-5-5" },
        { provider: "google", model: "gemini-test" },
      ],
    });
    expect(r).toMatchObject({ ok: 4, failed: 2 });
    const { db, schema } = mods.db;
    const runs = await db().select().from(schema.runs);
    expect(runs.filter((x) => x.status === "error").every((x) => x.provider === "google" && /down/.test(x.error!))).toBe(true);
    const mentions = await db().select().from(schema.runMentions);
    // "neon lights" is not a brand mention; Supabase is a competitor mention.
    expect(mentions.filter((m) => m.isBrand).every((m) => m.count === 3)).toBe(true);
    expect(mentions.some((m) => m.entity === "Supabase")).toBe(true);
    const calls = await db().select().from(schema.llmCalls);
    expect(calls.filter((c) => c.purpose === "answer")).toHaveLength(6);
  });

  it("extracts claims, drops invented ones, and does not duplicate on re-run", async () => {
    const s = await mods.extract.extractClaims(projectId);
    expect(s).toMatchObject({ runs: 4, kept: 12, failed: 0 });
    expect(s.dropped.quote_not_found).toBe(4);
    const again = await mods.extract.extractClaims(projectId);
    expect(again.runs).toBe(0);
  });

  it("groups claims into stable propositions", async () => {
    const g = await mods.group.groupClaims(projectId);
    expect(g).toMatchObject({ grouped: 12, newPropositions: 3, failed: 0 });
    expect((await mods.group.groupClaims(projectId)).grouped).toBe(0);
  });

  it("crawls the fixed set, honours robots.txt and builds chunks", async () => {
    const c = await mods.crawl.crawlProject(projectId);
    const { db, schema } = mods.db;
    const pages = await db().select().from(schema.pages);
    const byPath = Object.fromEntries(pages.map((p) => [new URL(p.url).pathname, p]));
    expect(byPath["/pricing"]).toMatchObject({ fetchStatus: "ok", pageType: "pricing", tier: 1 });
    expect(byPath["/faq"]).toMatchObject({ pageType: "faq", tier: 2 });
    expect(byPath["/blog/launch-price-change"]).toMatchObject({ pageType: "blog", tier: 3 });
    expect(byPath["/careers"]).toBeUndefined();
    expect(byPath["/pricing"].text).toContain("Launch | 10 GB | $5 / month");
    expect(byPath["/pricing"].modifiedAt?.toISOString().slice(0, 10)).toBe("2026-10-01");
    expect(c.ok).toBeGreaterThanOrEqual(5);
    const chunks = await db().select().from(schema.pageChunks);
    for (const ch of chunks) {
      const page = pages.find((p) => p.id === ch.pageId)!;
      expect(page.text!.slice(ch.startOffset, ch.endOffset)).toBe(ch.text);
    }
  });

  it("checks claims: verified quotes only, verdicts in code, needs-update flags", async () => {
    const s = await mods.judge.judgeClaims(projectId);
    expect(s.checked).toBe(3);
    expect(s.rejected).toBeGreaterThan(0); // the invented "free forever" quote
    const { db, schema } = mods.db;
    const quotes = await db()
      .select({ q: schema.evidenceQuotes, text: schema.pages.text })
      .from(schema.evidenceQuotes)
      .innerJoin(schema.pages, (await import("drizzle-orm")).eq(schema.evidenceQuotes.pageId, schema.pages.id));
    expect(quotes.length).toBeGreaterThan(0);
    for (const { q, text } of quotes) expect(text!.slice(q.startOffset, q.endOffset)).toBe(q.quote);
    expect(quotes.some(({ q }) => q.quote.includes("free forever"))).toBe(false);

    const claims = await mods.queries.claimsWithOutcomes(projectId);
    const by = (attr: string) => claims.find((c) => c.attribute === attr)!;
    expect(by("Free plan storage").outcome).toBe("confirmed");
    expect(by("Launch plan monthly price").outcome).toBe("conflicting");
    expect(by("Database branching").outcome).toBe("confirmed");

    const flags = await mods.queries.needsUpdateList(projectId);
    expect(flags).toHaveLength(1);
    expect(new URL(flags[0].pageUrl).pathname).toBe("/faq"); // the past blog post is not flagged
    expect(flags[0].authoritativeQuote).toBe("Launch | 10 GB | $5 / month");

    const sc = await mods.queries.projectScore(projectId);
    // 4 answers × 3 claims; 8 confirmed mentions, 4 conflicting.
    expect(sc.overall).toMatchObject({ mentions: 12, confirmed: 8, conflicting: 4 });
  });

  it("a user mark replaces the outcome in the score and in needs-update", async () => {
    const claims = await mods.queries.claimsWithOutcomes(projectId);
    const launch = claims.find((c) => c.attribute === "Launch plan monthly price")!;
    await mods.queries.setMark(launch.claimId, "accurate");
    const sc = await mods.queries.projectScore(projectId);
    expect(sc.overall.confirmed).toBe(12);
    const flags = await mods.queries.needsUpdateList(projectId);
    expect(flags.map((f) => new URL(f.pageUrl).pathname)).toEqual(["/pricing"]);
    await mods.queries.setMark(launch.claimId, null);
    // Overview queries.
    const cost = await mods.queries.costByPurpose(projectId, new Date(0));
    expect(cost.find((c) => c.purpose === "judge")?.calls).toBe(3);
    const vis = await mods.queries.visibilityByModel(projectId);
    expect(vis.byModel["openai:gpt-test"]).toMatchObject({ visibility: 1, ok: 2, total: 2 });
    expect(vis.byModel["google:gemini-test"]).toMatchObject({ visibility: null, ok: 0 });
    // Market leaderboard, as the Market page and the Overview build it.
    const { loadMarket } = await import("@/lib/market-data");
    const { leaderboard } = await import("@/lib/market");
    const project = (await mods.db.db().select().from(mods.db.schema.projects)).find((x) => x.id === projectId)!;
    const market = await loadMarket(project, Object.keys(vis.byModel));
    const named = leaderboard(market.now, market.brand, market.competitors).filter((r) => r.answers > 0);
    expect(named.map((r) => r.name)).toEqual(["Neon", "Supabase"]);
    expect((await mods.queries.needsUpdateList(projectId)).map((f) => new URL(f.pageUrl).pathname)).toEqual(["/faq"]);
  });

  it("starts only one job per project, even when two start at the same moment", async () => {
    const { startJob, activeJob } = await import("@/pipeline/jobs");
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const work = async () => {
      await gate;
    };
    const [a, b] = await Promise.all([startJob(projectId, "judge_claims", work), startJob(projectId, "judge_claims", work)]);
    expect([a.alreadyRunning, b.alreadyRunning].sort()).toEqual([false, true]);
    expect(a.jobId).toBe(b.jobId);
    release();
    for (let i = 0; i < 50 && (await activeJob(projectId)); i++) await new Promise((r) => setTimeout(r, 20));
    expect(await activeJob(projectId)).toBeNull();
  });

  it("the demo snapshot round-trips the whole database", async () => {
    const { exportSnapshot, importSnapshot } = await import("@/db/snapshot");
    const postgres = (await import("postgres")).default;
    const client = postgres(url!, { max: 1, onnotice: () => {} });
    try {
      // Full text: an exact round trip.
      const before = await exportSnapshot(client, "test", { excerpts: false });
      expect(before.tables.runs.length).toBeGreaterThan(0);
      expect(before.tables.page_chunks[0]).not.toHaveProperty("tsv");
      await client.unsafe("truncate projects, llm_calls, site_icons cascade");
      await importSnapshot(client, before);
      const after = await exportSnapshot(client, "test", { excerpts: false });
      expect(after.tables).toEqual(before.tables);
      // The generated search vectors are rebuilt, so evidence search still works after a load.
      const [{ n }] = await client<{ n: number }[]>`select count(*)::int as n from page_chunks where tsv is not null`;
      expect(n).toBe(before.tables.page_chunks.length);

      // Excerpts (the default for the shipped demo): page text is cut to the quoted lines, every
      // quote still equals its slice of the stored text, and chunks are rebuilt on import.
      const cut = await exportSnapshot(client, "test");
      expect(cut.pageText).toBe("excerpts");
      expect(cut.tables.page_chunks).toEqual([]);
      await client.unsafe("truncate projects, llm_calls, site_icons cascade");
      const counts = await importSnapshot(client, cut);
      expect(counts.page_chunks).toBeGreaterThan(0);
      const [{ bad }] = await client<{ bad: number }[]>`
        select count(*)::int as bad from evidence_quotes q join pages p on p.id = q.page_id
        where substr(p.text, q.start_offset + 1, q.end_offset - q.start_offset) <> q.quote`;
      expect(bad).toBe(0);
      const [{ quotes }] = await client<{ quotes: number }[]>`select count(*)::int as quotes from evidence_quotes`;
      expect(quotes).toBe(before.tables.evidence_quotes.length);
    } finally {
      await client.end();
    }
    // And the app reads it as before.
    const sc = await mods.queries.visibilityByModel(projectId);
    expect(sc.byModel["openai:gpt-test"]).toMatchObject({ visibility: 1, ok: 2, total: 2 });
  });
});
