import { iconDomain } from "@/lib/site-icon";
import { siteIcon } from "@/pipeline/site-icons";

/**
 * A website's logo, served from our cache (fetched once from the site on first request).
 * 404 when the site has no usable icon; the UI then shows the brand's initial.
 * SVGs are served with a locked-down CSP so a hostile icon can't run script.
 */
export async function GET(_req: Request, ctx: RouteContext<"/api/icon/[domain]">) {
  const domain = iconDomain(decodeURIComponent((await ctx.params).domain));
  if (!domain) return new Response("bad domain", { status: 400 });
  const icon = await siteIcon(domain);
  if (!icon) return new Response("no icon", { status: 404, headers: { "cache-control": "public, max-age=3600" } });
  return new Response(new Uint8Array(icon.data), {
    headers: {
      "content-type": icon.contentType,
      "cache-control": "public, max-age=604800, stale-while-revalidate=86400",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      "x-content-type-options": "nosniff",
    },
  });
}
