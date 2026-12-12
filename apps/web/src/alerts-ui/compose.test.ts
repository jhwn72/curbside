import { describe, expect, it } from "vitest";
import type { LawsuitRecord } from "@curbside/shared";
import { composeThread, docKind, scriptLanguage, type LawsuitItem } from "./compose";

// Shapes only: the record below is a test fixture for the composer, never shown or shipped as data.
const docket = { title: "A v. B, 8:00-cv-00000 (C.D. Cal.)", url: "https://www.courtlistener.com/docket/1/a-v-b/", publisher: "CourtListener" };
const complaint = { title: "Complaint, A v. B", url: "https://www.courtlistener.com/docket/1/1/a-v-b/", publisher: "CourtListener (RECAP)" };
const rule = { title: "Parking", url: "https://www.ada.gov/topics/parking/", publisher: "ada.gov" };
const record = {
  id: "r1", business_name: "B", business_type: "restaurant", city: "Irvine", location_precision: "address",
  filed_date: "2026-08-17", court: "C.D. Cal.", case_number: "8:00-cv-00000", issues: ["parking"], issues_quoted: [], laws_cited: [],
  sources: [docket, complaint], confidence: 0.9, first_seen: "2026-08-18", last_seen: "2026-08-18",
} as unknown as LawsuitRecord;
const words = { type: (t: string) => t, issue: (i: string) => i, date: (d: string) => d, miles: (n: number) => `${n} miles`, list: (x: string[]) => x.join(", ") };
const item = (extra: Partial<LawsuitItem> = {}) =>
  ({ kind: "lawsuit", record, score: 1, tier: "instant", matched_issues: [], applicability_status: "ready", distance_miles: 2, ...extra }) as LawsuitItem;

describe("composeThread", () => {
  it("cites court facts to the docket and place facts to the complaint", () => {
    const t = composeThread(item(), "restaurant", words, true);
    const by = Object.fromEntries(t.sentences.map((s) => [s.id, s.cites]));
    expect(t.docs.map((d) => d.kind)).toEqual(["docket", "filing"]);
    expect(by.sued).toEqual([1]);
    expect(by.near).toEqual([2]);
    expect(by.case).toEqual([1]);
    expect(t.sentences.every((s) => s.cites.length > 0)).toBe(true);
  });

  it("shows an applicability check only when it has its own source", () => {
    const applicability = { record_id: "r1", why_it_matters: "x", language: "en", checks: [
      { text: "sourced", source_index: 0 },
      { text: "unsourced", source_index: 5 },
    ] };
    const t = composeThread(item({ applicability, check_sources: [rule] }), "cafe_bakery", words, false);
    const checks = t.sentences.filter((s) => s.id.startsWith("check"));
    expect(checks).toHaveLength(1);
    expect(t.docs.at(-1)?.source.url).toBe(rule.url);
    expect(t.sentences.some((s) => s.parts.some((p) => p.text.includes("why_it_matters")))).toBe(false);
  });

  it("never claims a distance for a city-level location", () => {
    const t = composeThread(item({ record: { ...record, location_precision: "city" } } as Partial<LawsuitItem>), undefined, words, false);
    expect(t.sentences.find((s) => s.id === "near")).toBeUndefined();
  });

  it("reads source kinds and headline languages", () => {
    expect(docKind(rule)).toBe("rule");
    expect(docKind({ title: "x", url: "https://koreadaily.com/a", publisher: "Korea Daily" })).toBe("news");
    expect(scriptLanguage("장애인 소송")).toBe("ko");
    expect(scriptLanguage("Vụ kiện ADA")).toBe("vi");
  });
});
