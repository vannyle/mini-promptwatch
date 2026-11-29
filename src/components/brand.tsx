"use client";

import { useEffect, useRef, useState } from "react";
import { Tooltip } from "@/components/tooltip";
import { providerName, providerOf } from "@/lib/display";
import { modelName } from "@/lib/run-errors";
import { iconDomain } from "@/lib/site-icon";

/**
 * A brand's logo from its website (served by /api/icon, cached after the first fetch), on a
 * white tile so dark logos stay visible in dark mode. Falls back to the brand's initial when
 * the site has no usable icon.
 */
export function SiteLogo({ site, name, size = 20, className = "" }: { site?: string | null; name: string; size?: number; className?: string }) {
  const domain = site ? iconDomain(site) : null;
  // Failure is tracked per domain: the switcher keeps one tile mounted while the project changes.
  const [failedFor, setFailedFor] = useState<string | null>(null);
  const failed = failedFor !== null && failedFor === domain;
  const img = useRef<HTMLImageElement>(null);
  // An image that failed before hydration fired its error event before React listened for it.
  useEffect(() => {
    const el = img.current;
    if (domain && el?.complete && el.naturalWidth === 0) setFailedFor(domain);
  }, [domain]);
  const radius = Math.max(4, Math.round(size / 4));
  const box = { width: size, height: size, borderRadius: radius };
  if (!domain || failed)
    return (
      <span
        aria-hidden
        style={{ ...box, fontSize: Math.round(size * 0.5) }}
        className={`inline-grid shrink-0 place-items-center bg-foreground font-semibold leading-none text-surface ${className}`}
      >
        {name.trim().charAt(0).toUpperCase() || "?"}
      </span>
    );
  return (
    // color-scheme: light makes SVG logos with their own dark-mode styles render their light
    // version, which is the one meant for the white tile.
    <span aria-hidden style={{ ...box, colorScheme: "light" }} className={`inline-grid shrink-0 place-items-center overflow-hidden bg-white ring-1 ring-line ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- tiny cached icons; next/image adds nothing here */}
      <img
        ref={img}
        src={`/api/icon/${encodeURIComponent(domain)}`}
        alt=""
        width={Math.round(size * 0.75)}
        height={Math.round(size * 0.75)}
        loading="lazy"
        decoding="async"
        onError={() => setFailedFor(domain)}
        style={{ width: "75%", height: "75%", objectFit: "contain", colorScheme: "light" }}
      />
    </span>
  );
}

/**
 * The Mini Promptwatch mark: a speech bubble (what the assistants say) with a check in it
 * (checked against the brand's own site). Drawn with theme colours, so it inverts in dark mode.
 */
export function BrandMark({ size = 20, className = "" }: { size?: number; className?: string }) {
  return (
    <svg aria-hidden width={size} height={size} viewBox="0 0 32 32" className={`shrink-0 ${className}`}>
      <rect width="32" height="32" rx="8" fill="var(--gray-12)" />
      <path d="M8 11.5A3.5 3.5 0 0 1 11.5 8h9A3.5 3.5 0 0 1 24 11.5v6a3.5 3.5 0 0 1-3.5 3.5H15l-4.6 3.6c-.4.3-.9 0-.9-.4V21h.2A3.5 3.5 0 0 1 8 17.5z" fill="var(--gray-1)" />
      <path d="m12.4 14.6 2.4 2.4 4.8-5" fill="none" stroke="var(--accent)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Mark plus name, for the sidebar footer and the home page. */
export function BrandLockup({ size = 18, className = "" }: { size?: number; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <BrandMark size={size} />
      <span className="whitespace-nowrap font-semibold tracking-[-0.01em]">Mini Promptwatch</span>
    </span>
  );
}

/** The site whose icon stands for each provider's assistant: the logo people know from the app. */
export const PROVIDER_SITE: Record<string, string> = {
  anthropic: "claude.ai",
  google: "gemini.google",
  openai: "chatgpt.com",
  perplexity: "perplexity.ai",
};

/**
 * A model as its assistant's logo (Claude, Gemini, ChatGPT, Perplexity), with the exact model
 * in a tooltip: for dense lists like Claims, where the full name repeats on every row.
 * `count` adds "said it N times" to the tooltip and a small ×N next to the logo.
 */
export function ModelMark({ model, count, size = 20 }: { model: string; count?: number; size?: number }) {
  const provider = providerOf(model);
  const name = modelName(model);
  const times = count && count > 1 ? `, said it ${count} times` : "";
  return (
    <Tooltip
      label={`${name} (${providerName(provider)})${times}`}
      content={
        <>
          <span className="font-medium">{name}</span>
          <span className="opacity-70"> · {providerName(provider)}</span>
          {count && count > 1 ? <span className="block opacity-70">Said it {count} times</span> : null}
          <span className="block font-mono text-[11px] opacity-60">{model}</span>
        </>
      }
      className="items-center gap-1"
    >
      <SiteLogo site={PROVIDER_SITE[provider] ?? null} name={name} size={size} />
      {count && count > 1 ? <span className="text-xs tabular-nums text-muted">×{count}</span> : null}
    </Tooltip>
  );
}

/** The assistant's logo for a model ("anthropic:…" → Claude's), decorative: pair it with the name. */
export function ProviderLogo({ model, size = 16 }: { model: string; size?: number }) {
  const provider = providerOf(model) || model;
  return <SiteLogo site={PROVIDER_SITE[provider] ?? null} name={providerName(provider) || model} size={size} />;
}
