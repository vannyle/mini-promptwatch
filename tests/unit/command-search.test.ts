import { describe, expect, it } from "vitest";
import { searchCommands, type CommandItem } from "@/lib/command-search";

const items: CommandItem[] = [
  { id: "p-netlify", group: "Projects", label: "Netlify" },
  { id: "p-neon", group: "Projects", label: "Neon" },
  { id: "go-claims", group: "Go to", label: "Claims" },
  { id: "go-needs", group: "Go to", label: "Needs update" },
  { id: "go-market", group: "Go to", label: "Market" },
  { id: "a-run", group: "Actions", label: "Run a full check", keywords: "start answers" },
  { id: "a-dark", group: "Actions", label: "Theme: Dark", keywords: "appearance night" },
  { id: "c-1", group: "Claims", label: "Netlify's free plan includes 300 build minutes per month" },
  { id: "c-2", group: "Claims", label: "Netlify Edge Functions are based on Deno" },
];
const ids = (q: string) => searchCommands(items, q).map((x) => x.id);

describe("searchCommands", () => {
  it.each([
    ["", ["p-netlify", "p-neon", "go-claims", "go-needs", "go-market", "a-run", "a-dark", "c-1", "c-2"]],
    ["ne", ["p-netlify", "p-neon", "go-needs", "c-1", "c-2"]],
    ["needs", ["go-needs"]],
    ["night", ["a-dark"]],
    ["deno", ["c-2"]],
    ["build min", ["c-1"]],
    ["300", ["c-1"]],
    ["zzz", []],
  ])("%j", (q, expected) => expect(ids(q)).toEqual(expected));

  it("ranks a label that starts with the query first", () => expect(ids("neon")[0]).toBe("p-neon"));
  it("caps results per group", () => expect(searchCommands(items, "", 1).map((x) => x.id)).toEqual(["p-netlify", "go-claims", "a-run", "c-1"]));
});
