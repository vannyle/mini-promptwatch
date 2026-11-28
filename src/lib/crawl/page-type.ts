export type PageType = "pricing" | "legal" | "docs" | "faq" | "product" | "blog" | "changelog" | "other";

export const PAGE_TYPES: PageType[] = ["pricing", "legal", "docs", "faq", "product", "blog", "changelog", "other"];

const RULES: Array<[RegExp, PageType]> = [
  [/^\/(pricing|plans|billing)(\/|$)/, "pricing"],
  [/^\/(terms|tos|privacy|dpa|legal|security\/policy|subprocessors|sla|cookies?-policy)(\/|$|-)/, "legal"],
  [/^\/(docs|documentation|reference|api-reference|guides?)(\/|$)/, "docs"],
  [/^\/(faq|faqs|help|support)(\/|$)/, "faq"],
  [/^\/(changelog|release-notes|releases|whats-new)(\/|$)/, "changelog"],
  [/^\/(blog|news|press|articles|posts|stories|case-studies)(\/|$)/, "blog"],
  [/^\/(features?|product|products|platform|solutions|use-cases|compare|security|compliance|enterprise)(\/|$)/, "product"],
];

/** Hosts like docs.acme.com or help.acme.com say what their pages are when the path doesn't. */
const HOST_RULES: Array<[RegExp, PageType]> = [
  [/^(docs|doc|documentation|developers?|dev)\./, "docs"],
  [/^(help|support|kb|knowledge)\./, "faq"],
];

export function hostTypeFor(host: string): PageType | null {
  const h = host.toLowerCase().replace(/^www\./, "");
  for (const [re, type] of HOST_RULES) if (re.test(h)) return type;
  return null;
}

/**
 * Page type from URL rules: path rules first, then the host (docs.acme.com → docs,
 * help.acme.com → faq); on those hosts a blog- or product-looking path keeps the host's type. The main site's homepage counts as a product page. Editable in the UI.
 */
export function pageTypeFor(url: string): PageType {
  let path: string;
  let hostType: PageType | null;
  try {
    const u = new URL(url);
    path = u.pathname.toLowerCase();
    hostType = hostTypeFor(u.hostname);
  } catch {
    return "other";
  }
  // Ignore a leading locale segment like /en/ or /en-us/.
  path = path.replace(/^\/[a-z]{2}(-[a-z]{2})?(?=\/)/, "");
  if (path === "/" || path === "") return hostType ?? "product";
  for (const [re, type] of RULES) {
    if (!re.test(path)) continue;
    // On a docs or help host, generic paths like /articles or /products are its own pages.
    return hostType && (type === "blog" || type === "product") ? hostType : type;
  }
  return hostType ?? "other";
}
