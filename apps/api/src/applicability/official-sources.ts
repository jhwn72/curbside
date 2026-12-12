// Official rule pages per issue, so checks can cite the rule and not only a
// news story or docket. These URLs are typed by hand, never by the model. Their
// text is always fetched at run time; a page that doesn't load is left out.
import { matchingIssues, type BusinessProfile, type IssueCategory } from "@curbside/shared";
import type { AppContext } from "../context.js";
import { publisherFromUrl, type Source } from "../lib/sources.js";

/** Characters of each page given to Claude, and searched when checking a rule_ref. */
export const MAX_SOURCE_CHARS = 20_000;
const MAX_PAGES = 3;

/** `focus` asks Tavily for only the parts about this topic; used for very long pages. */
type OfficialPage = { title: string; url: string; focus?: string };

const guide = (title: string, slug: string): OfficialPage => ({
  title: `U.S. Access Board guide to the ADA Standards: ${title}`,
  url: `https://www.access-board.gov/ada/guides/${slug}/`,
});
const standards = (focus: string): OfficialPage => ({
  title: "2010 ADA Standards for Accessible Design",
  url: "https://www.ada.gov/law-and-regs/design-standards/2010-stds/",
  focus,
});
const doors = guide("Entrances, Doors, and Gates", "chapter-4-entrances-doors-and-gates");

export const OFFICIAL_PAGES: Record<IssueCategory, OfficialPage> = {
  parking: guide("Parking Spaces", "chapter-5-parking"),
  path_of_travel: guide("Accessible Routes", "chapter-4-accessible-routes"),
  entrance_ramp: guide("Ramps and Curb Ramps", "chapter-4-ramps-and-curb-ramps"),
  door_hardware: doors,
  door_width_threshold: doors,
  restroom: guide("Toilet Rooms", "chapter-6-toilet-rooms"),
  signage: guide("Signs", "chapter-7-signs"),
  counter_height: standards("sales and service counters, check-out aisles, counter height"),
  dining_surfaces: standards("dining surfaces and work surfaces, height, number of accessible seats"),
  fitting_room: standards("dressing, fitting, and locker rooms, bench"),
  pool_spa: standards("swimming pools, wading pools, and spas, accessible means of entry, pool lifts"),
  lodging_room: standards("transient lodging guest rooms with mobility and communication features"),
  website: { title: "Guidance on Web Accessibility and the ADA", url: "https://www.ada.gov/resources/web-guidance/" },
  service_animal: { title: "ADA Requirements: Service Animals", url: "https://www.ada.gov/resources/service-animals-2010-requirements/" },
  other: { title: "ADA Update: A Primer for Small Business", url: "https://www.ada.gov/resources/title-iii-primer/" },
};

/** Pages for a record's issues, the ones matching a feature the owner has first. */
export async function officialSources(
  ctx: AppContext,
  profile: BusinessProfile,
  issues: IssueCategory[],
): Promise<Source[]> {
  const ordered = [...new Set([...matchingIssues(profile, issues), ...issues])];
  const pages: OfficialPage[] = [];
  for (const issue of ordered.length ? ordered : (["other"] as const)) {
    const page = OFFICIAL_PAGES[issue];
    if (!pages.some((p) => p.url === page.url)) pages.push(page);
  }
  const loaded = await Promise.all(
    pages.slice(0, MAX_PAGES).map(async ({ title, url, focus }): Promise<Source[]> => {
      const content = await pageText(ctx, url, focus);
      return content ? [{ title, url, publisher: publisherFromUrl(url), content }] : [];
    }),
  );
  return loaded.flat();
}

/** Text of one page, or undefined if it can't be read. One URL per call, so pages are cached across records. */
export async function pageText(ctx: AppContext, url: string, focus?: string): Promise<string | undefined> {
  try {
    const res = await ctx.tavily.extract([url], focus ? { query: focus, chunksPerSource: 5 } : {});
    const text = res.results[0]?.rawContent?.trim();
    // A page must not be able to close its own <source> block in the prompt.
    return text?.replace(/<(\/?source)/gi, "< $1").slice(0, MAX_SOURCE_CHARS) || undefined;
  } catch {
    return undefined; // already logged in `usage`
  }
}
