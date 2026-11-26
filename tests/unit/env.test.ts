import { describe, expect, it } from "vitest";
import { parseModelRef } from "@/env";

describe("parseModelRef", () => {
  it("splits provider and model id", () => {
    expect(parseModelRef("anthropic:claude-sonnet-5-5")).toEqual({
      provider: "anthropic",
      model: "claude-sonnet-5-5",
    });
  });
});
