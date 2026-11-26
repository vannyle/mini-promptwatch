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

/** Page type from URL rules. The homepage counts as a product page. Editable in the UI. */
export function pageTypeFor(url: string): PageType {
  let path: string;
  try {
    path = new URL(url).pathname.toLowerCase();
  } catch {
    return "other";
  }
  // Ignore a leading locale segment like /en/ or /en-us/.
  path = path.replace(/^\/[a-z]{2}(-[a-z]{2})?(?=\/)/, "");
  if (path === "/" || path === "") return "product";
  for (const [re, type] of RULES) if (re.test(path)) return type;
  return "other";
}
