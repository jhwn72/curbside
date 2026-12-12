import type { AlertEmailInput } from "@curbside/shared";
import type { RenderOptions } from "./index";

// Product rules from the brief (sections 2, 5.2 and 10) that an email must never break: telling
// owners they're in violation or will be sued, and insults for the people who file. Every list
// runs on every email, since the written text can mix languages. Only phrases that are wrong
// wherever they appear belong here: a false match holds back a good alert.
const BANNED_WORDS = [
  // English
  // "If you are in violation" explains a rule and accuses no one, so it stays allowed.
  "(?<!\\b(if|whether|when|unless) )(you are|you're|your (\\p{L}+ ){1,3}(is|are)) in violation", "you will be sued", "you'll be sued",
  "shakedowns?", "scam(s|med|mers?|ming)?", "extortion", "serial plaintiffs?",
  // Spanish
  "usted está (en violación|violando|infringiendo|incumpliendo)", "su negocio está (en violación|violando|infringiendo|incumpliendo)",
  "(será|va a ser) demandad[oa]", "(lo|la|le) van a demandar", "(lo|la) demandarán",
  "extorsión", "extorsiones", "estafas?", "estafador(a|es|as)?", "demandantes? (en serie|serial|seriales)",
  // Vietnamese
  "(quý vị|bạn) (đang|đã) vi phạm", "(?<!(nếu|khi|liệu) )cơ sở (kinh doanh )?của (quý vị|bạn) vi phạm", "(quý vị|bạn) (sẽ|sắp) bị kiện", "tống tiền", "lừa đảo",
];
// Chinese puts no spaces between words and Korean adds endings, so these match anywhere.
const BANNED_ANYWHERE = [
  // Korean. Bare "사기" (fraud) is left out: it is also in "copier" and "before buying".
  "위반하고 (계십니다|계세요|있습니다|있어요)", "위반하셨(습니다|어요)", "소송을 당하(게 됩니다|게 돼요|게 될 ?(것|거)|실 ?(것|거))", "소송을 당할 (것|거)",
  "갈취", "사기꾼", "사기 소송", "소송꾼",
  // Chinese, Simplified and Traditional. "如果您违反" (if you break) and "您将被告知" (you will be told) stay allowed.
  "[您你](已经|已經|已|正在)(违反|違反|违规|違規|违法|違法)", "[您你](违反|違反|违规|違規|违法|違法)了", "[您你](的(店铺|店家|生意))?(将会|將會|一定会|一定會|将|將|会|會)被(起诉|起訴|提告|控告)",
  "敲诈", "敲詐", "勒索", "骗局", "騙局", "诈骗", "詐騙", "讹诈", "訛詐", "职业原告", "職業原告",
];
// \b only knows unaccented letters, so spell out "not inside a longer word". Keeps "scampi" allowed.
const BANNED = new RegExp(`(?<![\\p{L}\\p{N}])(${BANNED_WORDS.join("|")})(?![\\p{L}\\p{N}])|${BANNED_ANYWHERE.join("|")}`, "gu");

const bannedPhrases = (written: string) =>
  new Set(written.normalize("NFC").toLowerCase().replaceAll("’", "'").replace(/\s+/g, " ").match(BANNED));

const isWebUrl = (url: string) => {
  try {
    return ["http:", "https:"].includes(new URL(url).protocol);
  } catch {
    return false;
  }
};

/** Returns the reasons an alert must not go out. An empty list means it's fine to send. */
export function findProblems(input: AlertEmailInput, { applicabilitySources }: RenderOptions = {}): string[] {
  const problems: string[] = [];
  if (!isWebUrl(input.unsubscribe_url)) problems.push("unsubscribe_url is not a web link");
  if (!isWebUrl(input.delete_url)) problems.push("delete_url is not a web link");
  if (input.kind === "instant" && !input.items.length) problems.push("an instant alert needs at least one item");

  for (const { kind, record, applicability } of input.items) {
    const add = (problem: string) => problems.push(`${kind} ${record.id}: ${problem}`);
    if (applicability.record_id !== record.id) add("applicability belongs to a different record");
    if (!record.sources.length) add("no source");
    if (![...record.sources, ...(applicabilitySources?.[record.id] ?? [])].every((s) => isWebUrl(s.url))) add("a source URL is not a web link");
    if (!applicability.why_it_matters.trim()) add("missing 'how this applies to you'");
    if (applicability.checks.length < 1 || applicability.checks.length > 3) add("needs 1 to 3 checks");
    if (kind === "rule" && input.kind === "instant" && record.status === "proposed") add("proposed rules can't trigger an instant alert");
    // The bar keeps two texts from reading as one phrase.
    const rule = kind === "rule" ? [record.title, record.summary_plain] : [];
    const written = [...rule, applicability.why_it_matters, ...applicability.checks.map((c) => c.text)].join(" | ");
    for (const phrase of bannedPhrases(written)) add(`contains "${phrase}"`);
  }
  return problems;
}
