import pLimit, { type LimitFunction } from "p-limit";

/**
 * Plain HTTP fetch for evidence pages: 15 s timeout, 2 MB limit, HTML only, follows
 * redirects, honest user agent, at most 4 requests at once per host. Failures are
 * returned as a status, never thrown, so they can be recorded.
 */

export type FetchStatus =
  | "ok"
  | "not_modified"
  | "http_error"
  | "blocked"
  | "timeout"
  | "not_html"
  | "too_large"
  | "error";

export type FetchResult = {
  status: FetchStatus;
  httpStatus: number | null;
  finalUrl: string | null;
  body: string | null;
  etag: string | null;
  lastModified: string | null;
  error: string | null;
};

export const MAX_BYTES = 2 * 1024 * 1024;
export const TIMEOUT_MS = 15_000;

const hostLimits = new Map<string, LimitFunction>();
function limitFor(url: string): LimitFunction {
  let host = "";
  try {
    host = new URL(url).host;
  } catch {
    /* invalid URLs fail below */
  }
  let l = hostLimits.get(host);
  if (!l) {
    l = pLimit(4);
    hostLimits.set(host, l);
  }
  return l;
}

async function readLimited(res: Response, max: number): Promise<string | null> {
  const declared = Number(res.headers.get("content-length") ?? "0");
  if (declared > max) return null;
  if (!res.body) return await res.text();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return new TextDecoder("utf-8").decode(Buffer.concat(chunks));
}

export async function fetchPage(
  url: string,
  opts: { userAgent: string; etag?: string | null; accept?: "html" | "any"; timeoutMs?: number },
): Promise<FetchResult> {
  return limitFor(url)(async () => {
    const base: FetchResult = {
      status: "error",
      httpStatus: null,
      finalUrl: null,
      body: null,
      etag: null,
      lastModified: null,
      error: null,
    };
    try {
      const headers: Record<string, string> = {
        "user-agent": opts.userAgent,
        accept: opts.accept === "any" ? "*/*" : "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1",
      };
      if (opts.etag) headers["if-none-match"] = opts.etag;
      const res = await fetch(url, {
        headers,
        redirect: "follow",
        signal: AbortSignal.timeout(opts.timeoutMs ?? TIMEOUT_MS),
      });
      const r: FetchResult = {
        ...base,
        httpStatus: res.status,
        finalUrl: res.url || url,
        etag: res.headers.get("etag"),
        lastModified: res.headers.get("last-modified"),
      };
      if (res.status === 304) return { ...r, status: "not_modified" };
      if (res.status === 401 || res.status === 403 || res.status === 429) {
        return { ...r, status: "blocked", error: `HTTP ${res.status}` };
      }
      if (!res.ok) return { ...r, status: "http_error", error: `HTTP ${res.status}` };
      const ct = res.headers.get("content-type") ?? "";
      if (opts.accept !== "any" && ct && !/html|xml/i.test(ct)) {
        await res.body?.cancel();
        return { ...r, status: "not_html", error: ct };
      }
      const body = await readLimited(res, MAX_BYTES);
      if (body === null) return { ...r, status: "too_large", error: `larger than ${MAX_BYTES} bytes` };
      return { ...r, status: "ok", body };
    } catch (e) {
      const err = e as Error;
      if (err.name === "TimeoutError" || err.name === "AbortError") {
        return { ...base, status: "timeout", error: `no response in ${(opts.timeoutMs ?? TIMEOUT_MS) / 1000}s` };
      }
      const cause = (err as { cause?: { code?: string; message?: string } }).cause;
      return { ...base, status: "error", error: cause?.code ?? cause?.message ?? err.message };
    }
  });
}

export async function fetchText(url: string, userAgent: string): Promise<string | null> {
  const r = await fetchPage(url, { userAgent, accept: "any" });
  return r.status === "ok" ? r.body : null;
}
