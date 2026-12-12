// Numbered-sources pattern (brief 0, 2, 4.1): the model never writes a URL.
//
//   const numbered = numberSources(results.map(fromTavilyResult));
//   prompt = `${numbered.text}\n\nCite sources by their number.`;
//   // schema uses sourceIndex() / sourceIndexes() for citation fields
//   const sources = numbered.resolve(output.source_indexes);   // throws UnknownSourceIndexError
//
// Sources go to Claude as numbered blocks WITHOUT their URLs, so there is
// nothing to copy or garble. The server maps indexes back to the original
// Source objects and rejects any index it didn't hand out.
import { z } from "zod";

export type Source = {
  title: string;
  url: string;
  publisher: string;
  published_at?: string;
  /** Page text or snippet given to the model. Not part of the returned citation. */
  content?: string;
};

export type Citation = Omit<Source, "content">;

export class UnknownSourceIndexError extends Error {
  constructor(
    readonly index: number,
    readonly count: number,
  ) {
    super(`Model cited source [${index}] but only [1]..[${count}] were provided.`);
    this.name = "UnknownSourceIndexError";
  }
}

/** Zod field for a single 1-based source number. */
export const sourceIndex = () => z.number().int().min(1).describe("Number of a source block, e.g. 2 for [2].");
/** Zod field for a list of source numbers (at least one). */
export const sourceIndexes = () => z.array(sourceIndex()).min(1).describe("Numbers of the source blocks that support this.");

export type NumberedSources = {
  /** The blocks to put in the prompt. */
  text: string;
  sources: Source[];
  /** Map one 1-based index to its citation, or throw. */
  cite(index: number): Citation;
  /** Map indexes to citations (deduped, in order), or throw on any unknown index. */
  resolve(indexes: number[]): Citation[];
  /** True if every index is known. Use in a Zod refine to make bad indexes trigger the retry. */
  allKnown(indexes: number[]): boolean;
};

export function numberSources(sources: Source[], opts: { maxCharsPerSource?: number } = {}): NumberedSources {
  const max = opts.maxCharsPerSource ?? 12_000;
  const blocks = sources.map((s, i) => {
    const head = [
      `title: ${oneLine(s.title)}`,
      `publisher: ${oneLine(s.publisher)}`,
      s.published_at ? `published: ${oneLine(s.published_at)}` : undefined,
    ]
      .filter(Boolean)
      .join("\n");
    const body = (s.content ?? "").slice(0, max);
    return `<source index="${i + 1}">\n${head}\n\n${body}\n</source>`;
  });
  const known = (n: number) => Number.isInteger(n) && n >= 1 && n <= sources.length;
  const cite = (n: number): Citation => {
    if (!known(n)) throw new UnknownSourceIndexError(n, sources.length);
    const { content: _content, ...citation } = sources[n - 1]!;
    return citation;
  };
  return {
    text: blocks.join("\n\n"),
    sources,
    cite,
    resolve: (indexes) => [...new Set(indexes)].map(cite),
    allKnown: (indexes) => indexes.every(known),
  };
}

/** Publisher from a URL host, e.g. "www.ocregister.com" → "ocregister.com". */
export function publisherFromUrl(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "unknown";
  }
}

/** Adapter for Tavily search results. */
export function fromTavilyResult(r: {
  title: string;
  url: string;
  content: string;
  rawContent?: string;
  publishedDate?: string;
}): Source {
  return {
    title: r.title,
    url: r.url,
    publisher: publisherFromUrl(r.url),
    published_at: r.publishedDate || undefined,
    content: r.rawContent || r.content,
  };
}

function oneLine(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}
