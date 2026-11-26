import { z } from "zod";

export const TOPICS = [
  "pricing",
  "plans_limits",
  "features",
  "integrations",
  "performance",
  "security_compliance",
  "company",
  "support",
  "other",
] as const;
export type Topic = (typeof TOPICS)[number];

export const extractSchema = z.object({
  claims: z.array(
    z.object({
      statement: z.string().min(1).describe("Standalone factual claim that names the brand, at most 25 words"),
      answer_quote: z.string().min(1).describe("Verbatim span of the answer the claim came from"),
      topic: z.enum(TOPICS),
      attribute: z.string().min(1).describe('What the claim is about, e.g. "Launch plan monthly price"'),
      value: z.string().nullable().describe('The value claimed, e.g. "$19/month", or null'),
      polarity: z.enum(["affirms", "denies"]),
      time_qualifier: z.string().nullable(),
    }),
  ),
});
export type ExtractOutput = z.infer<typeof extractSchema>;

export const groupSchema = z.object({
  decision: z.enum(["same", "opposite", "new"]),
  candidate: z
    .string()
    .nullable()
    .describe('For "same" or "opposite": the candidate label, e.g. "C2". Otherwise null.'),
  new_statement: z
    .string()
    .nullable()
    .describe('For "new": the proposition as a neutral, affirmative statement. Otherwise null.'),
  new_polarity: z
    .enum(["affirms", "denies"])
    .nullable()
    .describe('For "new": whether the claim affirms or denies new_statement. Otherwise null.'),
  reason: z.string(),
});
export type GroupOutput = z.infer<typeof groupSchema>;

export const judgeSchema = z.object({
  pages: z.array(
    z.object({
      page_ref: z.string().describe('The page label, e.g. "P1"'),
      quotes: z.array(
        z.object({
          text: z.string().describe("Copied exactly from the page: whole sentences, no ellipses"),
          stance: z.enum(["supports", "contradicts", "related"]),
          hint: z.enum(["toward_true", "toward_false", "none"]),
          as_of: z.enum(["current", "past"]),
          explanation: z.string().describe("One sentence"),
        }),
      ),
    }),
  ),
});
export type JudgeOutput = z.infer<typeof judgeSchema>;
