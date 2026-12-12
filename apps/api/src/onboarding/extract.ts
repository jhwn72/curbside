// Profile extraction from the owner's ramble (brief 3.1): one Claude Sonnet
// tool call, streamed field by field, then checked by code:
// - every source quote must appear in what the owner wrote, or it is dropped
//   and that field's confidence is capped (nothing reads as "from: ..." unless
//   the owner said it);
// - missing risk-relevant fields are computed here, not trusted to the model;
// - the follow-up question exists only when something is missing, at most once.
import type { AppContext } from "../context.js";
import { MODELS } from "../lib/claude.js";
import {
  ExtractionSchema,
  FOLLOWUP_FIELDS,
  extractionToPartial,
  readPath,
  type Extraction,
  type FollowupField,
} from "./schema.js";

export const EXTRACT_TOOL = "record_business_profile";

export const EXTRACT_SYSTEM = `You turn a small-business owner's description of their business into a structured profile for Curbside, which helps Orange County, California businesses become accessible.

The owner may write in any language and may ramble. Rules:
- Record only what the owner actually said. Anything not said is null. Never guess, infer from the business type, or fill in typical values. A restaurant that didn't mention a restroom has customer_restroom null.
- Plain negatives count as facts: "no parking lot, customers park on the street" is customer_parking {"has_lot": false}. "We don't have a website" is online.has_website false with website_url null.
- address is a street address with a number. A street name alone ("on Bolsa Ave") is not an address: leave address null, you may still set city.
- website_url only if the owner said the address. Copy it as written.
- For every field you fill, add one evidence entry: the field path, the exact words from the owner's text copied verbatim (keep their language and spelling), and your confidence 0..1. Use object paths for grouped facts ("facility.customer_parking") or leaf paths ("facility.customer_parking.spaces").
- owner_language is the language the owner wrote in, not the language of the business's customers.
- followup_question: if any of these are null, write ONE short, warm line in owner_language asking only for the missing ones: street address, whether customers have parking (and a lot), whether customers can use a restroom, website. Otherwise null. Example: "Two quick things: what's the street address, and can customers use a restroom there?"
- Write the fields in the schema order.`;

export function extractPrompt(text: string, language?: string): string {
  const hint = language ? `\nThe owner's voice-typing language setting was "${language}". Use it only as a hint; detect owner_language from the text itself.\n` : "";
  return `${hint}\nThe owner's description:\n<owner_text>\n${text}\n</owner_text>`;
}

export type ExtractionOutcome = {
  extraction: Extraction;
  /** Profile-shaped object, nulls kept, quotes checked. */
  shaped: Record<string, unknown>;
  missing: FollowupField[];
  followupQuestion?: string;
};

export async function runExtraction(
  ctx: AppContext,
  text: string,
  language: string | undefined,
  onPartial?: (partial: Record<string, unknown>) => void,
): Promise<ExtractionOutcome> {
  const streamer = onPartial ? new PartialStreamer(onPartial, [text]) : undefined;
  const { data } = await ctx.claude.structured({
    model: MODELS.sonnet,
    system: EXTRACT_SYSTEM,
    prompt: extractPrompt(text, language),
    tool: {
      name: EXTRACT_TOOL,
      description: "Record the business profile described by the owner. Unmentioned fields are null.",
      schema: ExtractionSchema,
    },
    maxTokens: 6000,
    onPartial: streamer ? (snap) => streamer.push(snap) : undefined,
  });
  return finishExtraction(data, [text]);
}

/** Checks shared by extraction and follow-up. `texts` are everything the owner wrote. */
export function finishExtraction(data: Extraction, texts: string[], opts: { allowFollowup?: boolean } = {}): ExtractionOutcome {
  const extraction = { ...data, owner_language: normalizeLanguage(data.owner_language) };
  const shaped = extractionToPartial(extraction);
  verifyQuotes(shaped, texts);
  const missing = missingFields(shaped, extraction.online.has_website);
  let followupQuestion: string | undefined;
  if ((opts.allowFollowup ?? true) && missing.length > 0) {
    const q = extraction.followup_question?.trim();
    followupQuestion = q && q.length <= 300 ? q : fallbackQuestion(missing, extraction.owner_language);
  }
  return { extraction, shaped, missing, followupQuestion };
}

/** Risk-relevant fields still unknown. A stated "no website" is not missing. */
export function missingFields(shaped: Record<string, unknown>, hasWebsite?: boolean | null): FollowupField[] {
  return FOLLOWUP_FIELDS.filter((f) => {
    const v = readPath(shaped, f);
    if (f === "online.website_url") return (v === null || v === undefined || v === "") && hasWebsite !== false;
    return v === null || v === undefined || v === "";
  });
}

/** Drop quotes the owner never wrote; cap confidence of fields left without a real quote. */
export function verifyQuotes(shaped: Record<string, unknown>, texts: string[]): void {
  const haystack = texts.map(normalizeForMatch).join(" \u0000 ");
  const quotes = (shaped.source_quotes ?? {}) as Record<string, string>;
  const confidence = (shaped.confidence ?? {}) as Record<string, number>;
  for (const [path, quote] of Object.entries(quotes)) {
    const q = normalizeForMatch(quote);
    if (!q || !haystack.includes(q)) {
      delete quotes[path];
      confidence[path] = Math.min(confidence[path] ?? 0.5, 0.5);
    }
  }
  shaped.source_quotes = quotes;
  shaped.confidence = confidence;
}

function normalizeForMatch(s: string): string {
  return s
    .normalize("NFC")
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[.,!?;:"'()\-–—…]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** "vi-VN" → "vi", "zh-TW" → "zh-Hant". Falls back to "en" for anything unparseable. */
export function normalizeLanguage(tag: string | null | undefined): string {
  if (!tag) return "en";
  let canonical: string;
  try {
    canonical = Intl.getCanonicalLocales(tag.trim())[0] ?? "en";
  } catch {
    return "en";
  }
  const loc = new Intl.Locale(canonical);
  if (loc.language === "zh") {
    if (loc.script === "Hant" || ["TW", "HK", "MO"].includes(loc.region ?? "")) return "zh-Hant";
    return "zh-Hans";
  }
  return loc.language;
}

// Used only if Claude left followup_question empty while something is missing.
const FALLBACK: Record<string, { lead: string; items: Record<FollowupField, string>; join: string }> = {
  en: {
    lead: "One quick question so we can match you better:",
    items: {
      address: "what's the street address",
      "facility.customer_parking": "do customers have a parking lot",
      "facility.customer_restroom": "can customers use a restroom there",
      "online.website_url": "do you have a website (what's the address)",
    },
    join: "; ",
  },
  vi: {
    lead: "Cho chúng tôi hỏi nhanh một chút:",
    items: {
      address: "địa chỉ cửa tiệm là gì",
      "facility.customer_parking": "khách có bãi đậu xe không",
      "facility.customer_restroom": "khách có dùng được nhà vệ sinh ở đó không",
      "online.website_url": "tiệm có trang web không (địa chỉ là gì)",
    },
    join: "; ",
  },
  es: {
    lead: "Una pregunta rápida:",
    items: {
      address: "¿cuál es la dirección del negocio?",
      "facility.customer_parking": "¿los clientes tienen estacionamiento?",
      "facility.customer_restroom": "¿los clientes pueden usar un baño ahí?",
      "online.website_url": "¿tienen sitio web? (¿cuál es?)",
    },
    join: " ",
  },
  ko: {
    lead: "몇 가지만 여쭤볼게요:",
    items: {
      address: "가게 주소가 어떻게 되나요",
      "facility.customer_parking": "손님용 주차장이 있나요",
      "facility.customer_restroom": "손님이 화장실을 쓸 수 있나요",
      "online.website_url": "웹사이트가 있나요 (주소는요)",
    },
    join: "? ",
  },
  "zh-Hans": {
    lead: "简单问一下：",
    items: {
      address: "店铺的街道地址是什么",
      "facility.customer_parking": "顾客有停车场吗",
      "facility.customer_restroom": "顾客可以使用店里的洗手间吗",
      "online.website_url": "有网站吗（网址是什么）",
    },
    join: "？",
  },
  "zh-Hant": {
    lead: "簡單問一下：",
    items: {
      address: "店鋪的街道地址是什麼",
      "facility.customer_parking": "顧客有停車場嗎",
      "facility.customer_restroom": "顧客可以使用店裡的洗手間嗎",
      "online.website_url": "有網站嗎（網址是什麼）",
    },
    join: "？",
  },
};

export function fallbackQuestion(missing: FollowupField[], lang: string): string {
  const t = FALLBACK[lang] ?? FALLBACK.en!;
  const end = lang === "en" || lang === "vi" ? "?" : lang === "es" ? "" : lang === "ko" ? "?" : "？";
  return `${t.lead} ${missing.map((f) => t.items[f]).join(t.join)}${end}`.trim();
}

// ---------- Field-level streaming ----------

/**
 * Turns growing tool-input snapshots into field-level partials. A field is sent
 * once it is complete: Claude has moved on to a later key, so the value can no
 * longer grow ("9200 Bol" is never sent). Values that change are sent again.
 * Leaves still being written (the last key at each nesting level) wait for the
 * next snapshot or the final event.
 */
export class PartialStreamer {
  private sent = new Map<string, string>();
  constructor(
    private readonly emit: (partial: Record<string, unknown>) => void,
    /** What the owner wrote; quotes not found in it are never streamed. */
    private readonly texts: string[],
  ) {}

  push(snapshot: unknown): void {
    if (!snapshot || typeof snapshot !== "object") return;
    const leaves: [string[], unknown][] = [];
    collectComplete(snapshot as Record<string, unknown>, [], true, leaves);
    let partial: Record<string, unknown> | undefined;
    for (const [path, value] of leaves) {
      const key = path.join("\u0000");
      const json = JSON.stringify(value);
      if (this.sent.get(key) === json) continue;
      this.sent.set(key, json);
      partial = setIn(partial ?? {}, path, value);
    }
    if (partial) {
      const shaped = extractionToPartial(partial);
      if (Array.isArray(partial.evidence)) {
        verifyQuotes(shaped, this.texts);
      } else {
        delete shaped.source_quotes;
        delete shaped.confidence;
      }
      if (Object.keys(shaped).length) this.emit(shaped);
    }
  }
}

function collectComplete(obj: Record<string, unknown>, prefix: string[], onTrail: boolean, out: [string[], unknown][]) {
  const keys = Object.keys(obj);
  keys.forEach((k, i) => {
    const trailing = onTrail && i === keys.length - 1;
    const v = obj[k];
    const path = [...prefix, k];
    if (v && typeof v === "object" && !Array.isArray(v)) {
      collectComplete(v as Record<string, unknown>, path, trailing, out);
    } else if (k === "evidence" && prefix.length === 0 && Array.isArray(v)) {
      // Evidence items stream one by one; the last may still be growing. The
      // whole list is resent so the client's replace-on-merge keeps every quote.
      const done = trailing ? v.slice(0, -1) : v;
      if (done.length) out.push([path, done]);
    } else if (!trailing) {
      out.push([path, v]);
    }
  });
}

function setIn(obj: Record<string, unknown>, path: string[], value: unknown): Record<string, unknown> {
  let cur = obj;
  for (const p of path.slice(0, -1)) {
    if (!cur[p] || typeof cur[p] !== "object") cur[p] = {};
    cur = cur[p] as Record<string, unknown>;
  }
  cur[path[path.length - 1]!] = value;
  return obj;
}
