import { splitSentences, type Span } from "./sentences";

export type Chunk = { idx: number; text: string; start: number; end: number };

/**
 * Group sentences into chunks of about `size` sentences with `overlap` sentences shared
 * between neighbours. Offsets point into the original text, and chunk.text is always
 * text.slice(start, end).
 */
export function chunkText(text: string, size = 5, overlap = 1, sentences?: Span[]): Chunk[] {
  const sents = sentences ?? splitSentences(text);
  if (sents.length === 0) return [];
  const step = Math.max(1, size - overlap);
  const chunks: Chunk[] = [];
  for (let i = 0; i < sents.length; i += step) {
    const group = sents.slice(i, i + size);
    const start = group[0].start;
    const end = group[group.length - 1].end;
    chunks.push({ idx: chunks.length, text: text.slice(start, end), start, end });
    if (i + size >= sents.length) break;
  }
  return chunks;
}
