import { describe, expect, it } from "vitest";
import { checkCallsPerAnswer, estimateRun } from "@/lib/estimate";

const base = { extractModel: "anthropic:claude-sonnet-5-5", groupModel: "anthropic:claude-sonnet-5-5", judgeModel: "anthropic:claude-sonnet-5-5" };

describe("estimateRun", () => {
  it("counts answer calls as prompts × models", () => {
    const e = estimateRun({ ...base, prompts: 8, answerModels: ["anthropic:claude-sonnet-5-5", "google:gemini-3.8-flash"], full: false });
    expect(e).toMatchObject({ answerCalls: 16, checkCalls: 0, calls: 16 });
    expect(e.cost).toBeGreaterThan(0);
  });
  it("adds extract, grouping and judge calls for the full check", () => {
    const e = estimateRun({ ...base, prompts: 5, answerModels: ["anthropic:claude-sonnet-5-5"], full: true });
    // 5 extract + 5 × 10 group + 5 × 8 judge.
    expect(e).toMatchObject({ answerCalls: 5, checkCalls: 95, calls: 100, basis: "typical" });
    expect(e.low!).toBeLessThan(e.cost!);
    expect(e.high!).toBeGreaterThan(e.cost!);
  });
  it("is close to a real run: 8 prompts on Sonnet with search and Flash Lite without cost $4.64", () => {
    // A real Neon run on 28 Nov 2026: 16 answers, 194 grouping and 123 judge calls.
    const e = estimateRun({ ...base, prompts: 8, answerModels: ["anthropic:claude-sonnet-5-5", "google:gemini-3.5-flash-lite"], searchOff: ["google"], full: true });
    expect(e.cost!).toBeGreaterThan(4.64 * 0.75);
    expect(e.cost!).toBeLessThan(4.64 * 1.25);
    expect(4.64).toBeGreaterThanOrEqual(e.low!);
    expect(4.64).toBeLessThanOrEqual(e.high!);
  });
  it("uses the project's own calls per answer once it has run", () => {
    const history = { extractCalls: 20, groupCalls: 240, judgeCalls: 100 };
    expect(checkCallsPerAnswer(history)).toEqual({ group: 12, judge: 5, basis: "project" });
    const e = estimateRun({ ...base, prompts: 2, answerModels: ["anthropic:claude-sonnet-5-5"], full: true, history });
    expect(e).toMatchObject({ checkCalls: 2 + 24 + 10, basis: "project" });
    // Too little history to trust: typical numbers.
    expect(checkCallsPerAnswer({ extractCalls: 2, groupCalls: 90, judgeCalls: 90 }).basis).toBe("typical");
  });
  it("is null when a model has no price", () => {
    expect(estimateRun({ ...base, prompts: 1, answerModels: ["openai:unknown-model"], full: false }).cost).toBeNull();
  });
  it("leaves out the web search fee and the search results' input tokens when search is off", () => {
    const on = estimateRun({ ...base, prompts: 10, answerModels: ["google:gemini-3.8-flash"], full: false }).cost!;
    const off = estimateRun({ ...base, prompts: 10, answerModels: ["google:gemini-3.8-flash"], searchOff: ["google"], full: false }).cost!;
    // 10 search fees ($0.14) plus 10 × 24,500 fewer input tokens.
    expect(on - off).toBeGreaterThan(0.14);
  });
});
