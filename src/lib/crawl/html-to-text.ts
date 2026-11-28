import * as cheerio from "cheerio";
import type { AnyNode, Element } from "domhandler";

/**
 * HTML → plain text that keeps pricing tables and cards readable.
 *
 * - Junk (scripts, nav, footers, cookie banners, hidden content) is removed, but never the
 *   element that holds the page itself (see BANNER).
 * - Block elements become line breaks.
 * - Each table row becomes one line with cells joined by " | ".
 * - Whitespace is collapsed inside lines; empty lines are dropped.
 *
 * The result is stored as pages.text, and every quote offset refers to it.
 */

/** Never page content. */
const REMOVE = ["script", "style", "noscript", "svg", "template", "iframe", "canvas", "nav", "footer", "form button", "[role='navigation']", "[class*='skip-link' i]"].join(",");

/**
 * Usually junk, matched by attribute: cookie banners and hidden content. These rules are only
 * applied to elements that don't hold the page itself, because sites put the same words on the
 * page frame too: consent plugins add a class like "has-cookie-consent" to <body>, and a modal
 * sets aria-hidden on the app root while it is open. Inactive tab panels (monthly / annual
 * pricing) are hidden but are content, so they stay.
 */
const BANNER = [
  "[aria-hidden='true']",
  "[hidden]:not([role='tabpanel'])",
  "[id*='cookie' i]",
  "[class*='cookie' i]",
  "[id*='consent' i]",
  "[class*='consent' i]",
].join(",");

/** The page frame: html, body, main, or anything that contains the main content. */
function holdsPage(el: Element): boolean {
  const tag = el.tagName.toLowerCase();
  if (tag === "html" || tag === "body" || tag === "main") return true;
  const stack = [...el.children];
  while (stack.length) {
    const n = stack.pop()!;
    if (n.type !== "tag") continue;
    const t = (n as Element).tagName.toLowerCase();
    if (t === "main" || t === "article" || t === "h1") return true;
    stack.push(...(n as Element).children);
  }
  return false;
}

const BLOCK = new Set([
  "address",
  "article",
  "aside",
  "blockquote",
  "br",
  "dd",
  "details",
  "dialog",
  "div",
  "dl",
  "dt",
  "fieldset",
  "figcaption",
  "figure",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "hr",
  "li",
  "main",
  "ol",
  "p",
  "pre",
  "section",
  "summary",
  "table",
  "tbody",
  "thead",
  "tfoot",
  "ul",
  "caption",
]);

export type Extracted = { title: string | null; text: string };

export function htmlToText(html: string): Extracted {
  const $ = cheerio.load(html);
  const title = ($("meta[property='og:title']").attr("content") || $("title").first().text() || "").trim() || null;
  $(REMOVE).remove();
  $(BANNER)
    .filter((_, el) => !holdsPage(el as Element))
    .remove();

  const root = $("main").length === 1 ? $("main")[0] : $("body")[0] ?? $.root()[0];
  const parts: string[] = [];

  const walk = (node: AnyNode) => {
    if (node.type === "text") {
      parts.push((node as unknown as { data: string }).data);
      return;
    }
    if (node.type !== "tag") {
      if ("children" in node) for (const c of (node as Element).children) walk(c);
      return;
    }
    const el = node as Element;
    const tag = el.tagName.toLowerCase();
    if (tag === "tr") {
      const cells = $(el)
        .children("td,th")
        .toArray()
        .map((c) => collapse($(c).text()))
        .filter(Boolean);
      if (cells.length) parts.push("\n", cells.join(" | "), "\n");
      return;
    }
    if (tag === "img") {
      return;
    }
    const block = BLOCK.has(tag);
    if (block) parts.push("\n");
    for (const c of el.children) walk(c);
    if (block) parts.push("\n");
    else if (tag === "td" || tag === "th") parts.push(" ");
  };
  if (root) walk(root);

  const text = parts
    .join("")
    .split("\n")
    .map(collapse)
    .filter(Boolean)
    .join("\n");
  return { title, text };
}

function collapse(s: string): string {
  return s.replace(/[\s ]+/g, " ").trim();
}
