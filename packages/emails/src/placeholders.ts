// Layout samples only. Every value is a visible [placeholder], never a made-up lawsuit or
// rule. To see a template with real content, pass a JSON file of pipeline output to the
// preview script. The .invalid domain can never resolve to a real site.
import type { AlertEmailInput, AlertItem } from "@curbside/shared";

const url = (path: string) => `https://placeholder.invalid/${path}`;
const source = { title: "[source title]", url: url("source"), publisher: "[publisher]" };
const applicability = (record_id: string) => ({
  record_id,
  why_it_matters: "[why this matters to this business, tied to one fact from its profile]",
  checks: [
    { text: "[first thing to check]", rule_ref: "[rule section]", source_index: 0 },
    { text: "[second thing to check]", source_index: 0 },
  ],
  language: "en",
});

const lawsuit: AlertItem = {
  kind: "lawsuit",
  score: 0,
  applicability: applicability("placeholder-lawsuit"),
  record: {
    id: "placeholder-lawsuit", business_name: "[business name from the record]", business_type: "other",
    city: "[city]", location_precision: "city", court: "[court]", case_number: "[case number]",
    issues: [], issues_quoted: [], laws_cited: [], sources: [source], confidence: 0, first_seen: "", last_seen: "",
  },
};

const rule = (status: "effective" | "proposed"): AlertItem => ({
  kind: "rule",
  score: 0,
  applicability: applicability(`placeholder-rule-${status}`),
  record: {
    id: `placeholder-rule-${status}`, title: "[rule title from the record]", jurisdiction: "[jurisdiction]", kind: "guidance", status,
    summary_plain: "[plain summary of the rule change]", affects_business_types: "all", affects_features: [],
    sources: [source], confidence: 0,
  },
});

export function placeholderInput(kind: AlertEmailInput["kind"]): AlertEmailInput {
  return {
    kind,
    profile: {
      id: "placeholder-business", name: "[your business name]", business_type: "other", facility: {}, online: {},
      languages: [], owner_language: "en", source_quotes: {}, confidence: {},
    },
    items: structuredClone({ first: [lawsuit], instant: [lawsuit, rule("effective")], weekly: [lawsuit, rule("effective"), rule("proposed")] }[kind]),
    radius_note: kind === "first" ? "[note shown only when the search radius had to widen]" : undefined,
    unsubscribe_url: url("unsubscribe"),
    delete_url: url("delete"),
  };
}
