/**
 * What we know about each provider's current models, shown on the Models page so the choice
 * in .env is an informed one. Google rows were checked against Google's model, pricing and
 * rate-limit docs (ai.google.dev → aistudio.google.com/docs) on CHECKED_ON; re-check before a demo,
 * because model lists and free-tier limits change often.
 */
export const CHECKED_ON = "27 Nov 2026";

export type Role = "best" | "default" | "budget" | "preview";

export type CatalogModel = {
  ref: string;
  role: Role;
  /** One line on when to use it. */
  note: string;
  freeTier: boolean;
  /** Web search (grounding) on the free tier. */
  freeSearch: boolean;
  /** Paid list price per 1M tokens, as text (it may change on a known date). */
  price: string;
};

export const CATALOG: Record<string, { name: string; docs: string; models: CatalogModel[]; caveat?: string }> = {
  google: {
    name: "Google Gemini",
    docs: "https://ai.google.dev/gemini-api/docs/models",
    caveat:
      "Free tier: no Google Search grounding on Gemini 3 and newer, and small per-minute and per-day caps that vary by project (see AI Studio → Rate limit). Grounding on paid keys: 5,000 searches a month free, then $14 per 1,000.",
    models: [
      {
        ref: "google:gemini-4-carbon",
        role: "best",
        note: "Google's strongest reasoning model. Best judge for the fact check if you have a paid key. ai.google.dev's model list still shows only gemini-4-argon, so test this ID once on a paid key.",
        freeTier: false,
        freeSearch: false,
        price: "$2 / $10 until 30 Nov 2026, then $4 / $20",
      },
      {
        ref: "google:gemini-4-argon",
        role: "best",
        note: "Gemini 4, generally available since 13 Oct 2026; faster and cheaper frontier model. Paid keys only.",
        freeTier: false,
        freeSearch: false,
        price: "$2 / $10",
      },
      {
        ref: "google:gemini-3.8-flash",
        role: "default",
        note: "Google's most capable Flash model and this app's default Gemini answer model. Free tier allowed, but the daily cap is small.",
        freeTier: true,
        freeSearch: false,
        price: "$0.75 / $3.75 until 31 Dec 2026, then $1.50 / $7.50",
      },
      {
        ref: "google:gemini-3.5-flash-lite",
        role: "budget",
        note: "Fast and cheap, higher free-tier limits. What the free-tier trial run used; weaker as a judge.",
        freeTier: true,
        freeSearch: false,
        price: "$0.30 / $2.50",
      },
      {
        ref: "google:gemini-3.1-pro-preview",
        role: "preview",
        note: "Preview Pro model; previews can change or be retired at short notice.",
        freeTier: false,
        freeSearch: false,
        price: "see the pricing page",
      },
    ],
  },
};

export const ROLE_LABEL: Record<Role, string> = {
  best: "Most capable",
  default: "Default here",
  budget: "Budget / free tier",
  preview: "Preview",
};
