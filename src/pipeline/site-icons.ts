import { eq } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { env } from "@/env";
import { fetchText } from "@/lib/crawl/fetch";
import { iconCandidates, iconContentType } from "@/lib/site-icon";

/** A domain without a usable icon is tried again after a week. */
const RETRY_MISSING_MS = 7 * 24 * 3600_000;
/** Icons are small; anything bigger is skipped. */
const MAX_ICON_BYTES = 256 * 1024;
const TIMEOUT_MS = 6000;

export type SiteIcon = { contentType: string; data: Buffer };

const inflight = new Map<string, Promise<SiteIcon | null>>();

/**
 * The logo for a domain: from the cache, or fetched once (the homepage's declared icons,
 * best first, then /favicon.ico) and stored. Returns null when the site has no usable icon.
 */
export async function siteIcon(domain: string): Promise<SiteIcon | null> {
  const [row] = await db().select().from(schema.siteIcons).where(eq(schema.siteIcons.domain, domain));
  if (row?.data && row.contentType) return { contentType: row.contentType, data: Buffer.from(row.data, "base64") };
  if (row && Date.now() - row.fetchedAt.getTime() < RETRY_MISSING_MS) return null;
  let p = inflight.get(domain);
  if (!p) {
    p = fetchIcon(domain).finally(() => inflight.delete(domain));
    inflight.set(domain, p);
  }
  return p;
}

async function fetchIcon(domain: string): Promise<SiteIcon | null> {
  const ua = env().CRAWL_USER_AGENT;
  const home = `https://${domain}/`;
  const html = (await fetchText(home, ua).catch(() => null)) ?? (await fetchText(`https://www.${domain}/`, ua).catch(() => null)) ?? "";
  let found: (SiteIcon & { url: string }) | null = null;
  for (const url of iconCandidates(html, home).slice(0, 4)) {
    const got = await fetchImage(url, ua);
    if (got) {
      found = { ...got, url };
      break;
    }
  }
  const values = {
    domain,
    contentType: found?.contentType ?? null,
    data: found ? found.data.toString("base64") : null,
    sourceUrl: found?.url ?? null,
    fetchedAt: new Date(),
  };
  await db()
    .insert(schema.siteIcons)
    .values(values)
    .onConflictDoUpdate({ target: schema.siteIcons.domain, set: values });
  return found ? { contentType: found.contentType, data: found.data } : null;
}

async function fetchImage(url: string, userAgent: string): Promise<SiteIcon | null> {
  try {
    const res = await fetch(url, {
      headers: { "user-agent": userAgent, accept: "image/svg+xml,image/png,image/x-icon,image/*;q=0.8" },
      redirect: "follow",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const len = Number(res.headers.get("content-length") ?? 0);
    if (len > MAX_ICON_BYTES) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (!bytes.length || bytes.length > MAX_ICON_BYTES) return null;
    const contentType = iconContentType(res.headers.get("content-type"), url, bytes);
    return contentType ? { contentType, data: Buffer.from(bytes) } : null;
  } catch {
    return null;
  }
}
