/**
 * Finding a website's logo for project and competitor tiles. Pure, so it is unit-tested;
 * src/pipeline/site-icons.ts does the fetching and caching.
 */

/** "https://www.Netlify.com/pricing" or "netlify.com" → "netlify.com"; null if not a domain. */
export function iconDomain(input: string): string | null {
  const raw = input.trim().toLowerCase();
  if (!raw) return null;
  let host = raw;
  try {
    host = new URL(/^[a-z]+:\/\//.test(raw) ? raw : `https://${raw}`).hostname;
  } catch {
    return null;
  }
  host = host.replace(/\.$/, "").replace(/^www\./, "");
  return isPublicHost(host) ? host : null;
}

/**
 * A public-looking hostname: at least two labels and a letters-only top-level domain, which
 * rules out IP addresses, and none of the reserved or intranet suffixes (.local, .internal,
 * .localhost, …). The icon route fetches whatever domain it is given, so this keeps it from
 * being pointed at the machine's own network by name.
 */
export function isPublicHost(host: string): boolean {
  if (host.length > 253) return false;
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)) return false;
  return !/(^|\.)(localhost|local|internal|intranet|lan|home|corp|private|test|invalid|example|arpa)$/.test(host);
}

type Candidate = { url: string; score: number };

/**
 * Icon URLs declared in a page's <head>, best first: SVG icons, then the largest declared
 * size (apple-touch-icon is usually 180px), then plain icons; /favicon.ico last.
 */
export function iconCandidates(html: string, pageUrl: string): string[] {
  const out: Candidate[] = [];
  const links = html.match(/<link\b[^>]*>/gi) ?? [];
  for (const tag of links) {
    const rel = attr(tag, "rel")?.toLowerCase() ?? "";
    if (!/(^|\s)(icon|shortcut icon|apple-touch-icon|apple-touch-icon-precomposed)(\s|$)/.test(rel) && !/\bicon\b/.test(rel)) continue;
    if (/mask-icon/.test(rel)) continue; // single-colour Safari pinned-tab icons render black
    const href = attr(tag, "href");
    if (!href || href.startsWith("data:")) continue;
    let url: string;
    try {
      url = new URL(href, pageUrl).toString();
    } catch {
      continue;
    }
    const type = attr(tag, "type")?.toLowerCase() ?? "";
    const sizes = attr(tag, "sizes") ?? "";
    const size = Math.max(0, ...sizes.split(/\s+/).map((s) => Number(s.split("x")[0]) || 0));
    let score = size || (rel.includes("apple-touch-icon") ? 180 : 32);
    if (type.includes("svg") || /\.svg(\?|$)/i.test(url)) score = 1000;
    if (score > 512 && score < 1000) score = 300; // huge PNGs are slow; still good
    out.push({ url, score });
  }
  try {
    out.push({ url: new URL("/favicon.ico", pageUrl).toString(), score: 1 });
  } catch {
    /* ignore */
  }
  const seen = new Set<string>();
  return out
    .sort((a, b) => b.score - a.score)
    .map((c) => c.url)
    .filter((u) => (seen.has(u) ? false : (seen.add(u), true)));
}

function attr(tag: string, name: string): string | null {
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return m ? (m[2] ?? m[3] ?? m[4] ?? "").trim() : null;
}

/** Image types we serve back; anything else (HTML error pages, etc.) is rejected. */
export function iconContentType(header: string | null, url: string, bytes: Uint8Array): string | null {
  const h = (header ?? "").toLowerCase().split(";")[0].trim();
  if (/^image\/(png|svg\+xml|x-icon|vnd\.microsoft\.icon|webp|jpeg|gif)$/.test(h)) return h;
  // Some servers send icons as octet-stream: trust the magic bytes.
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return "image/png";
  if (bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && bytes[3] === 0) return "image/x-icon";
  if (/\.svg(\?|$)/i.test(url) && new TextDecoder().decode(bytes.slice(0, 200)).includes("<svg")) return "image/svg+xml";
  return null;
}
