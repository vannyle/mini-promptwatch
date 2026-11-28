import { costUsd } from "./cost";

/**
 * Rough cost of a run before starting it, from the price table and token counts measured in
 * real runs. It's an estimate to set expectations, not a quote: answers vary in length, and the
 * fact check depends on how many claims the answers make. So it is shown with a range, and a
 * project that has run before uses its own number of fact-check calls per answer.
 */
export const ASSUME = {
  /** With web search on, the search results are billed as input: about 25k tokens per answer. */
  answer: { inputTokens: 25_000, outputTokens: 1200 },
  answerNoSearch: { inputTokens: 500, outputTokens: 1200 },
  extract: { inputTokens: 2650, outputTokens: 1150 },
  group: { inputTokens: 1300, outputTokens: 120 },
  judge: { inputTokens: 6250, outputTokens: 950 },
  /**
   * Fact-check calls per answer when the project has no history. Grouping is one call per claim
   * mention (about 10 per answer in the Netlify and Neon runs); judging is one call per new
   * proposition (5 to 10 per answer).
   */
  groupPerAnswer: 10,
  judgePerAnswer: 8,
};

/** How far the fact-check part of a run usually lands from the estimate, both ways. */
export const RANGE = { low: 0.6, high: 1.6 };

/** A project's past model calls, to estimate its next run from its own numbers. */
export type RunHistory = { extractCalls: number; groupCalls: number; judgeCalls: number };

/** Below this many extracted answers, a project's own ratios are too noisy to use. */
const MIN_HISTORY = 5;

export type Estimate = {
  calls: number;
  cost: number | null;
  /** The likely range of the total cost; null when a model has no price. */
  low: number | null;
  high: number | null;
  answerCalls: number;
  checkCalls: number;
  /** Where the fact-check call counts came from. */
  basis: "project" | "typical";
};

const split = (ref: string) => {
  const [provider, ...rest] = ref.split(":");
  return [provider, rest.join(":")] as const;
};

/** Fact-check calls per answer: the project's own when it has enough history, else typical. */
export function checkCallsPerAnswer(history?: RunHistory | null): { group: number; judge: number; basis: Estimate["basis"] } {
  if (history && history.extractCalls >= MIN_HISTORY)
    return { group: history.groupCalls / history.extractCalls, judge: history.judgeCalls / history.extractCalls, basis: "project" };
  return { group: ASSUME.groupPerAnswer, judge: ASSUME.judgePerAnswer, basis: "typical" };
}

export function estimateRun(opts: {
  prompts: number;
  answerModels: string[];
  /** Providers called without web search (WEB_SEARCH_OFF). */
  searchOff?: string[];
  full: boolean;
  extractModel: string;
  groupModel: string;
  judgeModel: string;
  history?: RunHistory | null;
}): Estimate {
  const answers = opts.prompts * opts.answerModels.length;
  const sum = (parts: Array<[number | null, number]>) =>
    parts.reduce<number | null>((acc, [c, times]) => (acc === null || c === null ? null : acc + c * times), 0);

  const answerCost = sum(
    opts.answerModels.map((m) => {
      const [p, id] = split(m);
      const search = p !== "perplexity" && !opts.searchOff?.includes(p);
      const tokens = search ? ASSUME.answer : ASSUME.answerNoSearch;
      return [costUsd(p, id, { ...tokens, webSearchCalls: search ? 1 : 0, requests: 1 }), opts.prompts];
    }),
  );
  const per = checkCallsPerAnswer(opts.history);
  if (!opts.full) {
    return { calls: answers, cost: answerCost, low: answerCost, high: answerCost, answerCalls: answers, checkCalls: 0, basis: per.basis };
  }
  const [ep, eid] = split(opts.extractModel);
  const [gp, gid] = split(opts.groupModel);
  const [jp, jid] = split(opts.judgeModel);
  const groupCalls = Math.round(answers * per.group);
  const judgeCalls = Math.round(answers * per.judge);
  const checkCost = sum([
    [costUsd(ep, eid, ASSUME.extract), answers],
    [costUsd(gp, gid, ASSUME.group), groupCalls],
    [costUsd(jp, jid, ASSUME.judge), judgeCalls],
  ]);
  const total = (f: number) => (answerCost === null || checkCost === null ? null : answerCost + checkCost * f);
  const checkCalls = answers + groupCalls + judgeCalls;
  return { calls: answers + checkCalls, cost: total(1), low: total(RANGE.low), high: total(RANGE.high), answerCalls: answers, checkCalls, basis: per.basis };
}
