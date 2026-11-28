import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchImage } from "@/pipeline/site-icons";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const redirect = (to: string) => new Response(null, { status: 302, headers: { location: to } });

/** Stubs fetch with one response per call, recording the URLs requested. */
function serve(...responses: Response[]) {
  const urls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (u: URL | string) => {
      urls.push(String(u));
      return responses.shift() ?? new Response(null, { status: 404 });
    }),
  );
  return urls;
}

afterEach(() => vi.unstubAllGlobals());

describe("fetchImage", () => {
  it("follows a redirect to another public host", async () => {
    const urls = serve(redirect("https://cdn.example-cdn.com/i.png"), new Response(PNG, { headers: { "content-type": "image/png" } }));
    const got = await fetchImage("https://brand.com/favicon.png", "test");
    expect(got?.contentType).toBe("image/png");
    expect(urls).toEqual(["https://brand.com/favicon.png", "https://cdn.example-cdn.com/i.png"]);
  });

  it.each(["http://169.254.169.254/latest/meta-data", "http://localhost:5432/", "http://metadata.google.internal/", "file:///etc/passwd"])(
    "never requests a redirect to %s",
    async (target) => {
      const urls = serve(redirect(target));
      expect(await fetchImage("https://brand.com/favicon.ico", "test")).toBeNull();
      expect(urls).toEqual(["https://brand.com/favicon.ico"]);
    },
  );

  it("gives up after three redirects", async () => {
    const urls = serve(...Array.from({ length: 5 }, (_, i) => redirect(`https://brand.com/${i + 1}`)));
    expect(await fetchImage("https://brand.com/0", "test")).toBeNull();
    expect(urls).toHaveLength(4);
  });

  it("stops reading a body over 256 KB even without a Content-Length", async () => {
    const big = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(PNG);
        for (let i = 0; i < 40; i++) c.enqueue(new Uint8Array(8 * 1024));
        c.close();
      },
    });
    serve(new Response(big, { headers: { "content-type": "image/png" } }));
    expect(await fetchImage("https://brand.com/huge.png", "test")).toBeNull();
  });
});
