import { eq } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { env } from "@/env";
import { fetchText } from "@/lib/crawl/fetch";
import { iconCandidates, iconContentType, isPublicHost } from "@/lib/site-icon";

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

const MAX_REDIRECTS = 3;

/**
 * One icon, at most 256 KB. Redirects are followed by hand so that every hop must be a public
 * host over http(s): a site can't bounce the request to an internal address.
 */
export async function fetchImage(url: string, userAgent: string): Promise<SiteIcon | null> {
  try {
    let res: Response | null = null;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const u = new URL(url);
      if (!/^https?:$/.test(u.protocol) || !isPublicHost(u.hostname.toLowerCase())) return null;
      res = await fetch(u, {
        headers: { "user-agent": userAgent, accept: "image/svg+xml,image/png,image/x-icon,image/*;q=0.8" },
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const next = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
      if (!next) break;
      await res.body?.cancel();
      url = new URL(next, u).toString();
      res = null;
    }
    if (!res?.ok) return null;
    const bytes = await readCapped(res, MAX_ICON_BYTES);
    if (!bytes?.length) return null;
    const contentType = iconContentType(res.headers.get("content-type"), url, bytes);
    return contentType ? { contentType, data: Buffer.from(bytes) } : null;
  } catch {
    return null;
  }
}

/** The body, or null as soon as it passes `max` bytes (a missing Content-Length can't skip the limit). */
async function readCapped(res: Response, max: number): Promise<Uint8Array | null> {
  if (Number(res.headers.get("content-length") ?? 0) > max) return null;
  if (!res.body) return null;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}
