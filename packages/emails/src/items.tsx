import * as React from "react";
import { Heading, Link, Section, Text } from "react-email";
import type { AlertItem, BusinessProfile, LawsuitRecord, RuleChange } from "@curbside/shared";
import { milesAway, writeDate } from "./format";
import { color, link, small, text } from "./layout";
import { STRINGS, type Locale } from "./strings";
import type { Strings } from "./strings/types";

const label = { ...small, fontWeight: 700, margin: "16px 0 4px" };
type Source = LawsuitRecord["sources"][number];

function Sources({ sources, t }: { sources: Source[]; t: Strings }) {
  return (
    <Text style={small}>
      {t.sources(sources.length)}
      {sources.map((s, i) => (
        <React.Fragment key={i}>
          {i > 0 && "; "}
          <Link href={s.url} style={link}>{s.title}</Link> ({s.publisher})
        </React.Fragment>
      ))}
    </Text>
  );
}

function Lawsuit({ record, profile, t }: { record: LawsuitRecord; profile: BusinessProfile; t: Strings }) {
  const miles = milesAway(profile, record);
  const docket = [record.court, record.case_number].filter(Boolean).join(", ");
  return (
    <>
      <Text style={{ ...small, color: color.amber, fontWeight: 700, margin: "0 0 4px" }}>{t.suitLabel}</Text>
      <Heading as="h2" style={{ ...text, fontSize: "20px", fontWeight: 700, margin: "0 0 8px" }}>{record.business_name}</Heading>
      <Text style={text}>
        {t.suit({
          type: record.business_type,
          city: record.city,
          // A decimal point in every language, like the road signs and maps owners see here.
          miles: miles === undefined ? undefined : Math.max(miles, 0.1).toFixed(1),
          cityOnly: record.location_precision === "city",
          filed: writeDate(record.filed_date, t.dates),
          issues: record.issues,
        })}
      </Text>
      <Text style={small}>
        {docket && <>{docket}. </>}
        {record.outcome ? t.outcome(record.outcome.status, record.outcome.amount) : t.outcomeUnknown}
      </Text>
    </>
  );
}

function Rule({ record, t }: { record: RuleChange; t: Strings }) {
  const date = writeDate(record.effective_date, t.dates);
  // Titles and summaries come from the rule radar in English, whatever the email's language.
  return (
    <>
      <Text style={{ ...small, color: color.teal, fontWeight: 700, margin: "0 0 4px" }}>{t.ruleStatus[record.status]}</Text>
      <Heading as="h2" lang="en" style={{ ...text, fontSize: "20px", fontWeight: 700, margin: "0 0 8px" }}>{record.title}</Heading>
      <Text lang="en" style={text}>{record.summary_plain}</Text>
      {date && <Text style={small}>{t.effectiveDate(date.text)}</Text>}
    </>
  );
}

export function Item({ item, profile, locale }: { item: AlertItem; profile: BusinessProfile; locale: Locale }) {
  const t = STRINGS[locale];
  const { applicability, record } = item;
  return (
    <Section style={{ borderTop: `1px solid ${color.line}`, padding: "20px 0 8px" }}>
      {item.kind === "lawsuit" ? <Lawsuit record={item.record} profile={profile} t={t} /> : <Rule record={item.record} t={t} />}
      <Sources sources={record.sources} t={t} />
      <Section style={{ backgroundColor: color.tealTint, borderLeft: `4px solid ${color.teal}`, padding: "14px 16px" }}>
        <Text style={{ ...label, color: color.teal, margin: "0 0 4px" }}>{t.appliesToYou}</Text>
        <Text lang={applicability.language} style={{ ...text, margin: 0 }}>{applicability.why_it_matters}</Text>
      </Section>
      <Text style={label}>{t.whatToCheck}</Text>
      {applicability.checks.map((check, i) => {
        // Read as a 0-based index into record.sources. Waiting on John to confirm; the link
        // always shows that source's own title, and an out-of-range index shows no link.
        const source = record.sources[check.source_index];
        return (
          <Text key={i} style={{ ...text, margin: "0 0 10px" }}>
            {i + 1}. <span lang={applicability.language}>{check.text}</span>
            {check.rule_ref && ` (${check.rule_ref})`}
            {source && <> <Link href={source.url} style={link}>{source.title}</Link></>}
          </Text>
        );
      })}
    </Section>
  );
}
