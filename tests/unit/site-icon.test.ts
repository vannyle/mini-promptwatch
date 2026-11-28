import { describe, expect, it } from "vitest";
import { iconCandidates, iconContentType, iconDomain } from "@/lib/site-icon";

describe("iconDomain", () => {
  it.each([
    ["https://www.netlify.com/pricing", "netlify.com"],
    ["Vercel.com", "vercel.com"],
    ["aws.amazon.com/amplify", "aws.amazon.com"],
    ["http://127.0.0.1:4321", null],
    ["localhost", null],
    ["", null],
    ["netlify.com.", "netlify.com"],
    ["metadata.google.internal", null],
    ["printer.local", null],
    ["app.localhost", null],
    ["router.lan", null],
    ["10.0.0.1", null],
    ["[::1]", null],
  ])("%s → %s", (input, expected) => expect(iconDomain(input)).toBe(expected));
});

describe("iconCandidates", () => {
  const page = "https://www.netlify.com/";
  it("prefers SVG, then the largest size, then /favicon.ico", () => {
    const html = `<head>
      <link rel="icon" href="/favicon-32.png" sizes="32x32">
      <link rel="apple-touch-icon" href="/apple-touch-icon.png">
      <link rel="icon" type="image/svg+xml" href="https://cdn.netlify.com/icon.svg">
      <link rel="mask-icon" href="/pinned.svg" color="#000">
      <link rel="stylesheet" href="/x.css">
    </head>`;
    expect(iconCandidates(html, page)).toEqual([
      "https://cdn.netlify.com/icon.svg",
      "https://www.netlify.com/apple-touch-icon.png",
      "https://www.netlify.com/favicon-32.png",
      "https://www.netlify.com/favicon.ico",
    ]);
  });
  it("handles single quotes, unquoted attributes and data URLs", () => {
    const html = `<link rel='shortcut icon' href='/a.ico'><link rel=icon href=/b.png sizes=64x64><link rel="icon" href="data:image/png;base64,xx">`;
    expect(iconCandidates(html, page)).toEqual(["https://www.netlify.com/b.png", "https://www.netlify.com/a.ico", "https://www.netlify.com/favicon.ico"]);
  });
  it("falls back to /favicon.ico", () => expect(iconCandidates("<html></html>", page)).toEqual(["https://www.netlify.com/favicon.ico"]));
});

describe("iconContentType", () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
  const ico = new Uint8Array([0, 0, 1, 0]);
  const html = new TextEncoder().encode("<!doctype html>");
  it.each([
    ["image/png", "x.png", png, "image/png"],
    ["application/octet-stream", "/favicon.ico", ico, "image/x-icon"],
    ["text/html; charset=utf-8", "/favicon.ico", html, null],
    ["image/svg+xml", "/i.svg", new TextEncoder().encode("<svg/>"), "image/svg+xml"],
  ] as const)("%s %s", (h, url, bytes, expected) => expect(iconContentType(h, url, bytes)).toBe(expected));
});
