import { describe, expect, it } from "vitest";
import { failureReason, modelName } from "@/lib/run-errors";

describe("failureReason", () => {
  it.each([
    ["Failed after 2 attempts. Last error: AI_APICallError: You exceeded your current quota, please check your plan", "Quota exceeded"],
    ["This model is currently experiencing high demand. Spikes in demand are usually temporary.", "Provider busy"],
    ["The operation was aborted due to timeout", "Timed out"],
    ["anthropic is not configured (no API key)", "No access"],
    ["This model models/gemini-2.5-flash is no longer available to new users.", "Model unavailable"],
    ["something else", "Failed"],
    [null, "Failed"],
  ])("%s → %s", (input, expected) => {
    expect(failureReason(input)).toBe(expected);
  });
});

describe("modelName", () => {
  it.each([
    ["google:gemini-3.8-flash", "Gemini 3.8 Flash"],
    ["google:gemini-3.5-flash-lite", "Gemini 3.5 Flash Lite"],
    ["anthropic:claude-sonnet-5-5", "Claude Sonnet 5.5"],
    ["openai:gpt-6-astra", "GPT-6 Astra"],
    ["perplexity:sonar", "Sonar"],
  ])("%s → %s", (input, expected) => {
    expect(modelName(input)).toBe(expected);
  });
});
