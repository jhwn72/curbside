// Source threads: the first alert as sentences, each tied to the documents that back it.
//
// Nothing here is written by a model. Every sentence is a fact already on the lawsuit record
// (or on Jerry's applicability check, only when it carries its own source), and every citation
// points into the API's own sources arrays: record.sources, or check_sources for checks.
// A sentence whose fact has no source is left out, never shown uncited.
import type { LawsuitRecord } from "@curbside/shared";
import type { NearMe } from "@/dashboard/feed";
import { checkSource } from "@/dashboard/checks";

type Source = LawsuitRecord["sources"][number];
export type NearItem = NearMe["items"][number];
export type LawsuitItem = NearItem & { kind: "lawsuit"; record: LawsuitRecord };

export type DocKind = "docket" | "filing" | "news" | "rule";

/** One floating document: a real source, numbered in the order the text first cites it. */
export type Doc = {
  n: number;
  kind: DocKind;
  source: Source;
  /** Language of the headline, read from its script (news only). */
  language?: string;
};

/** A sentence piece: plain text, or a value shown in 600 weight. */
export type Part = { text: string; strong?: boolean; tone?: "recent" | "you" };

export type Sentence = { id: string; parts: Part[]; cites: number[] };

export type Thread = { sentences: Sentence[]; docs: Doc[]; record: LawsuitRecord; item: LawsuitItem };

const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

export function docKind(s: Source): DocKind {
  const h = host(s.url);
  if (h.endsWith("courtlistener.com")) return /recap|complaint/i.test(`${s.publisher} ${s.title}`) || /\/docket\/\d+\/\d+\//.test(s.url) ? "filing" : "docket";
  if (/(^|\.)ada\.gov$|\.gov$|leginfo|codes\.|iccsafe\.org|dgs\.ca\.gov/.test(h)) return "rule";
  return "news";
}

/** The language a headline is written in, from its characters. Undefined when it can't tell. */
export function scriptLanguage(text: string): string | undefined {
  if (/[가-힯]/.test(text)) return "ko";
  if (/[ăđơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i.test(text)) return "vi";
  if (/[一-鿿]/.test(text)) return "zh";
  if (/[ñ¿¡]|\b(demanda|negocio|discapacidad|dueños?|ley)\b/i.test(text)) return "es";
  if (/^[\x00-\x7f’“”–—]*$/.test(text)) return "en";
  return undefined;
}

/** The lawsuit the first alert is about: the feed's best-scored lawsuit (the API sorts by score). */
export function pickLawsuit(near: NearMe | undefined): LawsuitItem | undefined {
  const items = (near?.items ?? []).filter((i): i is LawsuitItem => i.kind === "lawsuit");
  return [...items].sort((a, b) => b.score - a.score)[0];
}

export type Words = {
  type: (t: string) => string;
  issue: (i: string) => string;
  date: (d: string) => string;
  miles: (n: number) => string;
  list: (xs: string[]) => string;
};

/**
 * Builds the sentences in English sentence frames; values come from the record.
 * `ownerType` lets the first sentence say "like yours" only when the types really match.
 */
export function composeThread(item: LawsuitItem, ownerType: string | undefined, w: Words, recent: boolean): Thread {
  const r = item.record;
  const docs: Doc[] = [];
  const numberOf = (s: Source) => {
    const seen = docs.find((d) => d.source.url === s.url);
    if (seen) return seen.n;
    const kind = docKind(s);
    const doc: Doc = { n: docs.length + 1, kind, source: s, language: kind === "news" ? scriptLanguage(s.title) : undefined };
    docs.push(doc);
    return doc.n;
  };

  const byKind = (k: DocKind) => r.sources.filter((s) => docKind(s) === k);
  const dockets = byKind("docket");
  const filings = byKind("filing");
  const news = byKind("news");
  // Court facts come from the docket; with no docket page, from the record's sources as a whole.
  const courtSrc = dockets.length ? dockets : r.sources;
  // What the business is and where it is: the complaint or the listing/news that placed it, else all.
  const placeSrc = [...filings, ...news].length ? [...filings, ...news] : r.sources;

  const sentences: Sentence[] = [];
  const add = (id: string, parts: Part[], srcs: Source[]) => {
    if (!srcs.length) return;
    sentences.push({ id, parts, cites: [...new Set(srcs.map(numberOf))] });
  };

  const same = ownerType && ownerType === r.business_type;
  // 1. Who was sued, when.
  add(
    "sued",
    [
      { text: r.business_name, strong: true },
      { text: `, ${same ? "a " + w.type(r.business_type).toLowerCase() + " like yours" : "a " + w.type(r.business_type).toLowerCase()} in ${r.city}, was sued` },
      ...(r.filed_date ? [{ text: " on " }, { text: w.date(r.filed_date), strong: true, tone: recent ? ("recent" as const) : undefined }] : []),
      { text: "." },
    ],
    courtSrc,
  );

  // 2. How close (computed by Curbside from the place the source gives; precise places only).
  if (item.distance_miles !== undefined && r.location_precision !== "city") {
    add("near", [{ text: "That's " }, { text: w.miles(item.distance_miles), strong: true, tone: "you" }, { text: " from your door." }], placeSrc);
  }

  // 3. The case itself.
  if (r.case_number || r.court) {
    add(
      "case",
      [
        { text: "The case is " },
        ...(r.case_number ? [{ text: r.case_number, strong: true }] : [{ text: "filed" }]),
        ...(r.court ? [{ text: ` in ${r.court}` }] : []),
        ...(r.plaintiff ? [{ text: ", brought by " }, { text: r.plaintiff, strong: true }] : []),
        ...(r.plaintiff_firm ? [{ text: ` through ${r.plaintiff_firm}` }] : []),
        { text: "." },
      ],
      courtSrc,
    );
  }

  // 4. What the complaint says was wrong.
  if (r.issues.length) {
    add("issues", [{ text: "The complaint points to " }, { text: w.list(r.issues.map(w.issue)).toLowerCase(), strong: true }, { text: "." }], placeSrc);
  }
  const quote = r.issues_quoted[0];
  if (quote) add("quote", [{ text: "In its words: " }, { text: `“${quote}”` }], placeSrc);

  // 5. How it ended, if it has.
  const outcomeSrc = r.outcome ? r.sources[r.outcome.source_index] : undefined;
  if (r.outcome && outcomeSrc) {
    add(
      "outcome",
      [{ text: "Status: " }, { text: r.outcome.status, strong: true }, ...(r.outcome.amount ? [{ text: `, ${r.outcome.amount}` }] : []), { text: "." }],
      [outcomeSrc],
    );
  }

  // 6. Jerry's applicability checks: only those with their own source (his sourced fix is coming).
  for (const [i, c] of (item.applicability?.checks ?? []).entries()) {
    const src = checkSource(item, c);
    if (!src) continue;
    add(`check-${i}`, [...(c.rule_ref ? [{ text: `${c.rule_ref}: `, strong: true }] : []), { text: c.text }], [src]);
  }

  return { sentences, docs, record: r, item };
}

/** Plain text of a sentence, for screen readers and titles. */
export const sentenceText = (s: Sentence) => s.parts.map((p) => p.text).join("");
