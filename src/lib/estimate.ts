import { costUsd } from "./cost";

/**
 * Rough cost of a run before starting it, from the price table and typical token counts seen
 * in this app's runs. It's an estimate to set expectations, not a quote: answers vary in length
 * and the fact check depends on how many claims the answers make.
 */
export const ASSUME = {
  answer: { inputTokens: 1500, outputTokens: 900 },
  extract: { inputTokens: 2500, outputTokens: 600 },
  group: { inputTokens: 1500, outputTokens: 400 },
  /** About two new propositions per answer, each judged against retrieved page chunks. */
  judgePerAnswer: 2,
  judge: { inputTokens: 6000, outputTokens: 500 },
};

export type Estimate = { calls: number; cost: number | null; answerCalls: number; checkCalls: number };

const split = (ref: string) => {
  const [provider, ...rest] = ref.split(":");
  return [provider, rest.join(":")] as const;
};

export function estimateRun(opts: {
  prompts: number;
  answerModels: string[];
  /** Providers called without web search (WEB_SEARCH_OFF). */
  searchOff?: string[];
  full: boolean;
  extractModel: string;
  groupModel: string;
  judgeModel: string;
}): Estimate {
  const answers = opts.prompts * opts.answerModels.length;
  let cost: number | null = 0;
  const add = (c: number | null, times = 1) => {
    cost = cost === null || c === null ? null : cost + c * times;
  };
  for (const m of opts.answerModels) {
    const [p, id] = split(m);
    const search = p === "perplexity" || opts.searchOff?.includes(p) ? 0 : 1;
    add(costUsd(p, id, { ...ASSUME.answer, webSearchCalls: search, requests: 1 }), opts.prompts);
  }
  let checkCalls = 0;
  if (opts.full) {
    const [ep, eid] = split(opts.extractModel);
    const [gp, gid] = split(opts.groupModel);
    const [jp, jid] = split(opts.judgeModel);
    add(costUsd(ep, eid, ASSUME.extract), answers);
    add(costUsd(gp, gid, ASSUME.group), answers);
    add(costUsd(jp, jid, ASSUME.judge), answers * ASSUME.judgePerAnswer);
    checkCalls = answers * (2 + ASSUME.judgePerAnswer);
  }
  return { calls: answers + checkCalls, cost, answerCalls: answers, checkCalls };
}
