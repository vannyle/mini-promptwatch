import { env, type ProviderName } from "@/env";

/**
 * Optional per-provider request pacing (PROVIDER_RPM, e.g. "google=12"), for free-tier keys
 * with a requests-per-minute cap. Calls to a paced provider start at most `rpm` times a minute,
 * shared across every step running in this process. Unpaced providers return at once.
 */
const nextSlot = new Map<string, number>();

export async function throttle(provider: ProviderName): Promise<void> {
  const rpm = env().PROVIDER_RPM[provider];
  if (!rpm) return;
  const gap = 60_000 / rpm;
  const now = Date.now();
  const at = Math.max(now, nextSlot.get(provider) ?? 0);
  nextSlot.set(provider, at + gap);
  if (at > now) await new Promise((r) => setTimeout(r, at - now));
}

/** Back-off before retrying: a paced provider that still says 429 gets a full minute window. */
export function retryDelayMs(provider: ProviderName, attempt: number, status?: number): number {
  if (status === 429 && env().PROVIDER_RPM[provider]) return 60_000;
  return 500 * 2 ** (attempt - 1);
}
