import * as React from "react";
import { Heading, Link, Section, Text } from "react-email";
import type { AlertItem, BusinessProfile, LawsuitRecord, RuleChange } from "@curbside/shared";
import { milesAway, writeDate } from "./format";
import { Box, Card, color, outlookOnly, small, text, title } from "./layout";
import { STRINGS, type Locale } from "./strings";
import { capitalize, type Strings } from "./strings/types";

type Source = LawsuitRecord["sources"][number];
/** Source lists by record id. */
export type SourceLists = Record<string, Source[]>;

// Goes inside a Text, which already sets the font.
const pill = { display: "inline-block", borderRadius: "999px", fontWeight: 500, lineHeight: "20px" };
const label = { ...text, fontSize: "15px", fontWeight: 600 };
const rule = { borderTop: `1px solid ${color.hairline}` };

/** Punctuation that replaces the pill shape in plain text and in Outlook for Windows, which draws no pills. */
const TextOnly = ({ children }: { children: string }) => (
  <>
    <span style={{ display: "none" }}>{children}</span>
    <span dangerouslySetInnerHTML={{ __html: outlookOnly(children) }} />
  </>
);

/** A small numbered link next to the sentence its source supports. The same number is in the card's source list. */
function Cite({ source, listed }: { source?: Source; listed: Source[] }) {
  const number = listed.findIndex((s) => s.url === source?.url) + 1;
  // An index that leads nowhere shows no link.
  if (!source || !number) return null;
  return (
    <>
      {"\u00a0"}
      <Link
        href={source.url}
        aria-label={`${number}: ${source.title}, ${source.publisher}`}
        // Inline, so the space before it can hold it on the same line as the sentence.
        style={{ ...pill, display: "inline", lineHeight: undefined, backgroundColor: color.fill, color: color.soft, fontSize: "13px", fontWeight: 600, padding: "3px 9px", textDecoration: "none", whiteSpace: "nowrap" }}
      >
        <TextOnly>[</TextOnly>{number}<TextOnly>]</TextOnly>
      </Link>
    </>
  );
}

/** What kind of item this is. The dot repeats what the words say, so nothing depends on color. */
function Tag({ children, recent }: { children: string; recent?: boolean }) {
  return (
    <Text style={{ ...text, ...pill, fontSize: "15px", padding: "6px 14px", backgroundColor: recent ? color.recentTint : color.fill, color: recent ? color.recentText : color.soft }}>
      {recent && <span aria-hidden style={{ display: "inline-block", width: "8px", height: "8px", borderRadius: "8px", backgroundColor: color.recent, marginRight: "8px", verticalAlign: "1px" }} />}
      {children}
    </Text>
  );
}

type Level = "h2" | "h3";

const Title = ({ as, children, lang }: { as: Level; children: string; lang?: string }) => (
  <Heading as={as} lang={lang} style={{ ...title, margin: "16px 0 12px" }}>{children}</Heading>
);

/** One table of rows. React Email's Row makes a whole table per row, which adds up in a long email. */
const Rows = ({ children }: { children: React.ReactNode }) => (
  <table role="presentation" width="100%" cellPadding={0} cellSpacing={0} border={0}><tbody>{children}</tbody></table>
);

function Fact({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <tr>
      <td style={{ ...small, ...rule, width: "38%", padding: "11px 12px 11px 0", verticalAlign: "top" }}>{name}</td>
      <td style={{ ...text, ...rule, fontSize: "16px", lineHeight: "1.45", padding: "11px 0", verticalAlign: "top" }}>{children}</td>
    </tr>
  );
}

// The app's meaning of "recent": filed in the last 12 months.
const YEAR = 365 * 86_400_000;
const isRecent = (filed?: string) => filed !== undefined && Date.now() - Date.parse(filed) <= YEAR;

function Lawsuit({ record, listed, profile, level, t }: { record: LawsuitRecord; listed: Source[]; level: Level; profile: BusinessProfile; t: Strings }) {
  const miles = milesAway(profile, record);
  const { outcome } = record;
  return (
    <>
      <Tag recent={isRecent(record.filed_date)}>{t.suitLabel}</Tag>
      <Title as={level}>{record.business_name}</Title>
      <Text style={text}>
        {t.suit({
          type: record.business_type,
          city: record.city,
          // A decimal point in every language, like the road signs and maps owners see here.
          miles: miles === undefined ? undefined : Math.max(miles, 0.1).toFixed(1),
          cityOnly: record.location_precision === "city",
          filed: writeDate(record.filed_date, t.dates),
        })}
        <Cite source={record.sources[0]} listed={listed} />
      </Text>
      {record.issues.length > 0 && (
        <>
          <Text style={{ ...small, marginTop: "18px" }}>{t.issuesCited}</Text>
          <Text style={{ ...text, marginTop: "8px" }}>
            {record.issues.map((issue, i) => (
              <React.Fragment key={issue}>
                {i > 0 && <><TextOnly>,</TextOnly>{" "}</>}
                <span style={{ ...pill, backgroundColor: color.fill, fontSize: "16px", padding: "7px 15px", margin: "0 4px 8px 0", verticalAlign: "top" }}>{capitalize(t.issue[issue])}</span>
              </React.Fragment>
            ))}
          </Text>
        </>
      )}
      <Section style={{ paddingTop: "14px" }}><Rows>
        <Fact name={t.outcome}>
          {outcome ? [t.outcomeStatus[outcome.status], outcome.amount].filter(Boolean).join(" · ") : t.outcomeUnknown}
          {outcome && <Cite source={record.sources[outcome.source_index]} listed={listed} />}
        </Fact>
        {record.court && <Fact name={t.court}>{record.court}</Fact>}
        {record.case_number && <Fact name={t.caseNumber}>{record.case_number}</Fact>}
      </Rows></Section>
    </>
  );
}

function Rule({ record, listed, level, t }: { record: RuleChange; listed: Source[]; level: Level; t: Strings }) {
  const date = writeDate(record.effective_date, t.dates);
  // Titles and summaries come from the rule radar in English, whatever the email's language.
  return (
    <>
      <Tag>{t.ruleStatus[record.status]}</Tag>
      <Title as={level} lang="en">{record.title}</Title>
      <Text style={text}>
        <span lang="en">{record.summary_plain}</span>
        <Cite source={record.sources[0]} listed={listed} />
      </Text>
      {date && (
        <Section style={{ paddingTop: "18px" }}><Rows>
          <Fact name={record.status === "proposed" ? t.plannedDate : t.effectiveDate}>{date.text}</Fact>
        </Rows></Section>
      )}
    </>
  );
}

/** One suit or rule as a card. `level` keeps the headings in order under whatever is above the card. */
export function Item({ item, checkSources = [], profile, locale, level }: { item: AlertItem; checkSources?: Source[]; level: Level; profile: BusinessProfile; locale: Locale }) {
  const t = STRINGS[locale];
  const { applicability, record } = item;
  // Checks count into their own list, never record.sources: no link is better than a wrong one. Both lists show as one, with each page once.
  const listed = [...record.sources, ...checkSources].filter((s, i, all) => all.findIndex((o) => o.url === s.url) === i);
  const heading = { role: "heading", "aria-level": level === "h2" ? 3 : 4 };
  return (
    <Card>
      {item.kind === "lawsuit" ? <Lawsuit record={item.record} listed={listed} level={level} profile={profile} t={t} /> : <Rule record={item.record} listed={listed} level={level} t={t} />}

      {/* Teal always means "you": why it matters to this owner, and their checklist. */}
      <Box gap="20px" style={{ backgroundColor: color.youTint, borderRadius: "18px", padding: "20px 22px 22px" }}>
        <Text {...heading} style={{ ...label, color: color.youText, marginBottom: "6px" }}>{t.appliesToYou}</Text>
        <Text lang={applicability.language} style={text}>{applicability.why_it_matters}</Text>
      </Box>

      <Text {...heading} style={{ ...label, color: color.youText, margin: "28px 0 6px" }}>{t.whatToCheck}</Text>
      <Rows>{applicability.checks.map((check, i) => (
        <tr key={i}>
          <td aria-hidden style={{ width: "24px", padding: "10px 14px 10px 0", verticalAlign: "top" }}>
            <div style={{ width: "20px", height: "20px", border: `2px solid ${color.you}`, borderRadius: "8px", marginTop: "1px", lineHeight: "20px" }} />
          </td>
          <td style={{ ...text, padding: "10px 0", verticalAlign: "top" }}>
            <span lang={applicability.language}>{check.text}</span>
            {check.rule_ref && <span style={{ color: color.muted }}> ({check.rule_ref})</span>}
            <Cite source={checkSources[check.source_index]} listed={listed} />
          </td>
        </tr>
      ))}</Rows>

      <Section style={{ paddingTop: "22px" }}>
        <Section style={{ ...rule, padding: "18px 0 4px" }}>
          <Text style={small}>{t.sources}</Text>
        </Section>
        <Rows>{listed.map((s, i) => (
          <tr key={i}>
            <td style={{ ...small, width: "26px", padding: "7px 0", verticalAlign: "top" }}>{i + 1}</td>
            <td style={{ ...small, padding: "7px 0", verticalAlign: "top" }}>
              <Link href={s.url} style={{ color: color.ink, textDecoration: "underline" }}>{s.title}</Link>
              <br />
              {s.publisher}
            </td>
          </tr>
        ))}</Rows>
      </Section>
    </Card>
  );
}
