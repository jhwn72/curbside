// Synthetic shapes (example.org), not records; nothing here ships.
import { describe, expect, it } from "vitest";
import { checkSource } from "./checks";
import type { NearMe } from "./feed";

type Item = NearMe["items"][number];
const src = (url: string) => ({ url, title: url, publisher: "p", retrieved_at: "2026-12-01T00:00:00.000Z" }) as Item["record"]["sources"][number];
const check = { text: "Measure the ramp", source_index: 1 };
const item = (over: Partial<Item>) =>
  ({
    kind: "lawsuit",
    score: 50,
    tier: "weekly",
    matched_issues: [],
    applicability_status: "ready",
    applicability: { record_id: "r", why_it_matters: "w", checks: [check], language: "en" },
    record: { sources: [src("https://court.example.org/a"), src("https://court.example.org/b")] },
    ...over,
  }) as Item;

describe("checkSource", () => {
  it("reads the index from check_sources, the list the text was written against", () => {
    expect(checkSource(item({ check_sources: [src("https://court.example.org/a"), src("https://rules.example.org/official")] }), check)?.url).toBe(
      "https://rules.example.org/official",
    );
  });
  it("never falls back to record.sources, whose indexes can differ", () => {
    expect(checkSource(item({}), check)).toBeUndefined();
  });
});
