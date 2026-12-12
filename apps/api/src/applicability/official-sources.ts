// Official rule pages per issue, so checks can cite the rule and not only a
// news story or docket. These URLs are typed by hand, never by the model. Their
// text is always fetched at run time; a page that doesn't load is left out.
import type { IssueCategory } from "@curbside/shared";
import type { AppContext } from "../context.js";
import { SpendCeilingError } from "../lib/limits.js";
import { MissingKeyError } from "../lib/provider.js";
import { publisherFromUrl, type Source } from "../lib/sources.js";
import { amounts } from "./numbers.js";

/** Characters of each page given to Claude, and searched when checking a rule_ref. Longer pages are excerpted. */
export const MAX_SOURCE_CHARS = 20_000;
const MAX_PAGES = 4;

/**
 * `focus` asks Tavily for only the parts about this topic; used for very long pages.
 * `topics` are the words that matter most when a page is longer than MAX_SOURCE_CHARS.
 */
type OfficialPage = { title: string; url: string; focus?: string; topics?: string };

const guide = (title: string, slug: string, topics?: string): OfficialPage => ({
  title: `U.S. Access Board guide to the ADA Standards: ${title}`,
  url: `https://www.access-board.gov/ada/guides/${slug}/`,
  topics,
});
const standards = (focus: string): OfficialPage => ({
  title: "2010 ADA Standards for Accessible Design",
  url: "https://www.ada.gov/law-and-regs/design-standards/2010-stds/",
  focus,
});
const doors = guide("Entrances, Doors, and Gates", "chapter-4-entrances-doors-and-gates", "hardware threshold width clearance opening force closer");

export const OFFICIAL_PAGES: Record<IssueCategory, OfficialPage> = {
  parking: guide("Parking Spaces", "chapter-5-parking", "van accessible space aisle sign width slope"),
  path_of_travel: guide("Accessible Routes", "chapter-4-accessible-routes"),
  entrance_ramp: guide("Ramps and Curb Ramps", "chapter-4-ramps-and-curb-ramps"),
  door_hardware: doors,
  door_width_threshold: doors,
  restroom: guide("Toilet Rooms", "chapter-6-toilet-rooms", "mirror sink lavatory faucet pipe grab bar clearance dispenser door"),
  signage: guide("Signs", "chapter-7-signs", "van parking entrance restroom door height raised braille"),
  counter_height: standards("sales and service counters, check-out aisles, counter height"),
  dining_surfaces: standards("dining surfaces and work surfaces, height, number of accessible seats"),
  fitting_room: standards("dressing, fitting, and locker rooms, bench"),
  pool_spa: standards("swimming pools, wading pools, and spas, accessible means of entry, pool lifts"),
  lodging_room: standards("transient lodging guest rooms with mobility and communication features"),
  website: { title: "Guidance on Web Accessibility and the ADA", url: "https://www.ada.gov/resources/web-guidance/" },
  service_animal: { title: "ADA Requirements: Service Animals", url: "https://www.ada.gov/resources/service-animals-2010-requirements/" },
  other: { title: "ADA Update: A Primer for Small Business", url: "https://www.ada.gov/resources/title-iii-primer/" },
};

// California's building code (chapter 11B) is often stricter than the federal rule. This guide for
// business owners is the only current state page found (and read) that gives measurements. It is from
// the 2022 code; the state's list of 2025 changes has none to parking or exterior routes. The full
// 11B text is a PDF over 10 MB. Other topics get CALIFORNIA_NOTE until there is a page for them.
const californiaParking: OfficialPage = {
  title: "California Commission on Disability Access: Guide to Accessible Parking for business owners (2022 California Building Code)",
  url: "https://www.dgs.ca.gov/-/media/Divisions/CCDA/Tabs/Resources-Page/Documents/2024/CCDA-Guide-to-Accessible-Parking-APC-Business-Owners-and-Operators-2024.pdf",
  topics: "parking space aisle wide long slope sign van inches feet",
};
export const CALIFORNIA_PAGES: Partial<Record<IssueCategory, OfficialPage>> = {
  parking: californiaParking,
  path_of_travel: californiaParking,
};

/** Added by code after a check that rests on a federal building rule only. */
export const CALIFORNIA_NOTE: Record<string, string> = {
  en: "California's own rule may be stricter. A Certified Access Specialist (CASp) can tell you.",
  es: "La norma de California puede ser más estricta. Un especialista certificado en accesibilidad (CASp) puede decírselo.",
  vi: "Quy định riêng của California có thể nghiêm ngặt hơn. Chuyên viên tiếp cận có chứng nhận (CASp) có thể giải đáp.",
  ko: "캘리포니아 자체 기준은 더 엄격할 수 있습니다. 공인 접근성 전문가(CASp)에게 확인할 수 있습니다.",
  "zh-Hans": "加州自己的规定可能更严格。认证无障碍专家（CASp）可以帮您确认。",
  "zh-Hant": "加州自己的規定可能更嚴格。認證無障礙專家（CASp）可以幫您確認。",
};

/** True if `url` is a federal building rule and no California page on the same topic is in `sources`. */
export function needsCaliforniaNote(url: string, sources: Source[]): boolean {
  const topics = (Object.keys(OFFICIAL_PAGES) as IssueCategory[]).filter(
    (i) => OFFICIAL_PAGES[i].url === url && !["website", "service_animal", "other"].includes(i),
  );
  return topics.length > 0 && !topics.some((i) => sources.some((s) => s.content && s.url === CALIFORNIA_PAGES[i]?.url));
}

/** Pages for these issues, most important first (repeats are fine). `about` is what the record says, to pick excerpts. */
export async function officialSources(ctx: AppContext, issues: IssueCategory[], about = ""): Promise<Source[]> {
  const pages = new Map<string, OfficialPage>();
  for (const issue of issues.length ? issues : (["other"] as const)) {
    for (const page of [CALIFORNIA_PAGES[issue], OFFICIAL_PAGES[issue]]) if (page) pages.set(page.url, page);
  }
  const loaded = await Promise.all(
    [...pages.values()].slice(0, MAX_PAGES).map(async ({ title, url, focus, topics }): Promise<Source[]> => {
      const content = await pageText(ctx, url, `${about} ${topics ?? ""}`, focus);
      return content ? [{ title, url, publisher: publisherFromUrl(url), content }] : [];
    }),
  );
  return loaded.flat();
}

/** Text of one page (the parts about `about`, if long), or undefined if it can't be read. One URL per call, so pages are cached across records. */
export async function pageText(ctx: AppContext, url: string, about: string, focus?: string): Promise<string | undefined> {
  const options = focus ? { query: focus, chunksPerSource: 5 } : {};
  const read = async (o: object) => (await ctx.tavily.extract([url], { ...options, ...o })).results[0]?.rawContent?.trim();
  try {
    // "Couldn't read it" is cached like any other answer, so ask once more past the cache.
    const text = (await read({})) || (await read({ ttlHours: 0 }));
    return text ? excerpt(text, about) : undefined;
  } catch (e) {
    // Not about this page: stop, rather than write with whatever pages were cached.
    if (e instanceof MissingKeyError || e instanceof SpendCeilingError) throw e;
    return undefined; // already logged in `usage`
  }
}

/** The parts of a long page that fit in `max`: those with the words in `about` and with measurements first, in page order. */
export function excerpt(text: string, about: string, max = MAX_SOURCE_CHARS): string {
  if (text.length <= max) return text;
  const parts: string[] = [];
  for (const line of text.split(/\n+/).flatMap((l) => l.match(/[\s\S]{1,1000}(?:\s|$)|\S{1000}/g) ?? [])) {
    if (parts.length && parts.at(-1)!.length < 600) parts[parts.length - 1] += `\n${line}`;
    else parts.push(line);
  }
  // A word that comes up twice (in the suit and in the page's topics) counts twice.
  const words = about.toLowerCase().match(/[a-z]{3,}/g)?.map((w) => w.replace(/s$/, "")) ?? [];
  const ranked = parts
    .map((part, i) => {
      const lower = part.toLowerCase();
      return { i, score: 2 * words.filter((w) => lower.includes(w)).length + Math.min(amounts(part).length, 4) };
    })
    .sort((a, b) => b.score - a.score || a.i - b.i);
  const keep = new Set<number>();
  let size = 0;
  for (const { i } of ranked) {
    const next = size + parts[i]!.length + 7; // 7: the gap mark
    if (next <= max) {
      keep.add(i);
      size = next;
    }
  }
  return parts.flatMap((p, i) => (keep.has(i) ? [p] : keep.has(i - 1) ? ["[...]"] : [])).join("\n");
}
