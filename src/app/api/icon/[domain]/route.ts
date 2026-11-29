import { iconDomain } from "@/lib/site-icon";
import { siteIcon } from "@/pipeline/site-icons";

/**
 * A website's logo, served from our cache (fetched once from the site on first request).
 * 204 when the site has no usable icon; the UI then shows the brand's initial.
 * SVGs are served with a locked-down CSP so a hostile icon can't run script.
 */
export async function GET(_req: Request, ctx: RouteContext<"/api/icon/[domain]">) {
  const domain = iconDomain(decodeURIComponent((await ctx.params).domain));
  if (!domain) return new Response("bad domain", { status: 400 });
  const icon = await siteIcon(domain);
  // No usable icon: 204 rather than 404. The <img> still fails (so the tile falls back to the
  // brand's initial), but browsers don't log a 204 as a failed resource in the console.
  if (!icon) return new Response(null, { status: 204, headers: { "cache-control": "public, max-age=3600" } });
  return new Response(new Uint8Array(icon.data), {
    headers: {
      "content-type": icon.contentType,
      "cache-control": "public, max-age=604800, stale-while-revalidate=86400",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      "x-content-type-options": "nosniff",
    },
  });
}
