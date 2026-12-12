import type { BusinessType, IssueCategory, RuleChange } from "@curbside/shared";

/** The suits in one email, reduced to what all of them share. */
export type SuitGroup = {
  count: number;
  /** "other" when the suits are against different kinds of businesses. */
  type: BusinessType;
  /** Undefined when the suits are in more than one city. */
  city?: string;
  /** Issues every suit cites, at most two. Empty when they share none. */
  issues: IssueCategory[];
};

/** A date already written in the owner's language. `day` is false when the source gives only a month or a year. */
export type WrittenDate = { text: string; day: boolean };

export type Suit = {
  type: BusinessType;
  city: string;
  /** Distance from the owner's business, such as "0.8". Undefined when either address isn't known. */
  miles?: string;
  /** True when the source names the city but not the address. */
  cityOnly: boolean;
  filed?: WrittenDate;
};

export type OutcomeStatus = "settled" | "dismissed" | "judgment" | "pending";

/**
 * Everything an email says in one language. Anything with a value in it is a whole-sentence
 * function, so each language keeps its own word order. A missing entry fails the typecheck.
 */
export type Strings = {
  /** The tag used to write dates. */
  dates: string;
  ruleStatus: Record<RuleChange["status"], string>;

  // Subjects. They stay in plain record facts, so they can't overstate.
  suitSubject(suits: SuitGroup): string;
  suitAndRuleSubject(suits: SuitGroup, rules: number): string;
  /** Two or more rule updates and no suits. A single rule uses its status and title. */
  rulesSubject(rules: number): string;
  nothingSubject: string;

  firstHeading: string;
  firstIntro: string;
  firstEmpty: string;
  instantIntro: string;
  weeklyHeading: string;
  weeklyIntro: string;
  weeklyEmpty: string;
  weeklySuits: string;
  weeklyRules: string;

  suitLabel: string;
  /** The paragraph that says what happened: who, where and when. */
  suit(suit: Suit): string;
  /** Goes above the issue names. */
  issuesCited: string;
  issue: Record<IssueCategory, string>;
  outcome: string;
  outcomeStatus: Record<OutcomeStatus, string>;
  outcomeUnknown: string;
  court: string;
  caseNumber: string;
  effectiveDate: string;
  /** For proposed rules, which have no effective date yet. */
  plannedDate: string;
  sources: string;
  appliesToYou: string;
  whatToCheck: string;
  openDashboard: string;

  notLegalAdvice: string;
  whyYouGetThis(businessName?: string): string;
  unsubscribe: string;
  deleteData: string;
};

/** Joins words the way the language does: "a, b and c", "a, b y c", "a、b和c". */
export function lister(tag: string): (parts: string[]) => string {
  const format = new Intl.ListFormat(tag, { type: "conjunction", style: "long" });
  return (parts) => format.format(parts);
}

export const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
