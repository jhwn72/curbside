import type { AlertEmailInput } from "@curbside/shared";

// Product rules from the brief (sections 2, 5.2 and 10) that an email must never break.
const BANNED = [
  "you are in violation", "you're in violation", "you will be sued", "you'll be sued",
  "shakedown", "scam", "extortion", "serial plaintiff",
];

const isWebUrl = (url: string) => {
  try {
    return ["http:", "https:"].includes(new URL(url).protocol);
  } catch {
    return false;
  }
};

/** Returns the reasons an alert must not go out. An empty list means it's fine to send. */
export function findProblems(input: AlertEmailInput): string[] {
  const problems: string[] = [];
  if (!isWebUrl(input.unsubscribe_url)) problems.push("unsubscribe_url is not a web link");
  if (!isWebUrl(input.delete_url)) problems.push("delete_url is not a web link");
  if (input.kind === "instant" && !input.items.length) problems.push("an instant alert needs at least one item");

  for (const { kind, record, applicability } of input.items) {
    const add = (problem: string) => problems.push(`${kind} ${record.id}: ${problem}`);
    if (applicability.record_id !== record.id) add("applicability belongs to a different record");
    if (!record.sources.length) add("no source");
    if (!record.sources.every((s) => isWebUrl(s.url))) add("a source URL is not a web link");
    if (!applicability.why_it_matters.trim()) add("missing 'how this applies to you'");
    if (applicability.checks.length < 1 || applicability.checks.length > 3) add("needs 1 to 3 checks");
    if (kind === "rule" && input.kind === "instant" && record.status === "proposed") add("proposed rules can't trigger an instant alert");
    const written = [applicability.why_it_matters, ...applicability.checks.map((c) => c.text)].join(" ").toLowerCase();
    for (const phrase of BANNED) if (new RegExp(`\\b${phrase}\\b`).test(written)) add(`contains "${phrase}"`);
  }
  return problems;
}
