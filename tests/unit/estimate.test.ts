import { describe, expect, it } from "vitest";
import { estimateRun } from "@/lib/estimate";

const base = { extractModel: "anthropic:claude-sonnet-5-5", groupModel: "anthropic:claude-sonnet-5-5", judgeModel: "anthropic:claude-sonnet-5-5" };

describe("estimateRun", () => {
  it("counts answer calls as prompts × models", () => {
    const e = estimateRun({ ...base, prompts: 8, answerModels: ["anthropic:claude-sonnet-5-5", "google:gemini-3.8-flash"], full: false });
    expect(e).toMatchObject({ answerCalls: 16, checkCalls: 0, calls: 16 });
    expect(e.cost).toBeGreaterThan(0);
  });
  it("adds about four fact-check calls per answer for the full check", () => {
    const e = estimateRun({ ...base, prompts: 5, answerModels: ["anthropic:claude-sonnet-5-5"], full: true });
    expect(e).toMatchObject({ answerCalls: 5, checkCalls: 20, calls: 25 });
  });
  it("is null when a model has no price", () => {
    expect(estimateRun({ ...base, prompts: 1, answerModels: ["openai:unknown-model"], full: false }).cost).toBeNull();
  });
  it("leaves out the web search fee when search is off", () => {
    const on = estimateRun({ ...base, prompts: 10, answerModels: ["google:gemini-3.8-flash"], full: false }).cost!;
    const off = estimateRun({ ...base, prompts: 10, answerModels: ["google:gemini-3.8-flash"], searchOff: ["google"], full: false }).cost!;
    expect(on - off).toBeCloseTo(0.14, 5);
  });
});
