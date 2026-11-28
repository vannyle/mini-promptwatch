/** A short, human reason for a failed model call, from the provider's error text. */
export function failureReason(error: string | null | undefined): string {
  const e = (error ?? "").toLowerCase();
  if (/quota|resource_exhausted|rate.?limit|\b429\b/.test(e)) return "Quota exceeded";
  if (/high demand|overloaded|unavailable|\b503\b|\b529\b/.test(e)) return "Provider busy";
  if (/timeout|timed out|aborted/.test(e)) return "Timed out";
  if (/not configured|api key|unauthori[sz]ed|\b401\b|\b403\b/.test(e)) return "No access";
  if (/not found|no longer available|\b404\b/.test(e)) return "Model unavailable";
  return "Failed";
}

/** "google:gemini-3.8-flash" → "Gemini 3.8 Flash"; "anthropic:claude-sonnet-5-5" → "Claude Sonnet 5.5". */
export function modelName(ref: string): string {
  const id = ref.includes(":") ? ref.split(":").slice(1).join(":") : ref;
  const parts = id.split("-");
  const out: string[] = [];
  for (const part of parts) {
    const prev = out[out.length - 1];
    if (/^\d+$/.test(part) && prev && /^\d+(\.\d+)*$/.test(prev)) out[out.length - 1] = `${prev}.${part}`;
    else if (part.toLowerCase() === "gpt") out.push("GPT");
    else out.push(/^\d/.test(part) ? part : part.charAt(0).toUpperCase() + part.slice(1));
  }
  return out.join(" ").replace(/^GPT (\d)/, "GPT-$1");
}
