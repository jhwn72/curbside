import * as React from "react";
import { Heading, Link, Section, Text } from "react-email";
import type { AlertItem, BusinessProfile, LawsuitRecord, RuleChange } from "@curbside/shared";
import { capitalize, formatDate, joinList, milesAway } from "./format.ts";
import { color, link, small, text } from "./layout.tsx";
import { BUSINESS, ISSUE, OUTCOME, RULE_STATUS } from "./strings.ts";

const label = { ...small, fontWeight: 700, margin: "16px 0 4px" };
type Source = LawsuitRecord["sources"][number];

function Sources({ sources }: { sources: Source[] }) {
  return (
    <Text style={small}>
      {sources.length === 1 ? "Source: " : "Sources: "}
      {sources.map((s, i) => (
        <React.Fragment key={i}>
          {i > 0 && "; "}
          <Link href={s.url} style={link}>{s.title}</Link> ({s.publisher})
        </React.Fragment>
      ))}
    </Text>
  );
}

function Lawsuit({ record, profile }: { record: LawsuitRecord; profile: BusinessProfile }) {
  const filed = formatDate(record.filed_date);
  const miles = milesAway(profile, record);
  const where =
    miles !== undefined ? `, about ${miles < 0.1 ? "0.1" : miles.toFixed(1)} miles from you`
    : record.location_precision === "city" ? " (exact address not in source)" : "";
  const docket = [record.court, record.case_number].filter(Boolean).join(", ");
  return (
    <>
      <Text style={{ ...small, color: color.amber, fontWeight: 700, margin: "0 0 4px" }}>Accessibility suit</Text>
      <Heading as="h2" style={{ ...text, fontSize: "20px", fontWeight: 700, margin: "0 0 8px" }}>{record.business_name}</Heading>
      <Text style={text}>
        {capitalize(BUSINESS[record.business_type].one)} in {record.city}{where} was sued over accessibility
        {filed ? ` on ${filed}` : ""}.{filed ? "" : " The source doesn't give a filing date."}
        {record.issues.length > 0 && ` The suit cites ${joinList(record.issues.map((i) => ISSUE[i]))}.`}
      </Text>
      <Text style={small}>
        {docket && <>{docket}. </>}
        {record.outcome
          ? `Outcome: ${OUTCOME[record.outcome.status]}${record.outcome.amount ? `, ${record.outcome.amount}` : ""}.`
          : "Outcome not reported."}
      </Text>
    </>
  );
}

function Rule({ record }: { record: RuleChange }) {
  const date = formatDate(record.effective_date);
  return (
    <>
      <Text style={{ ...small, color: color.teal, fontWeight: 700, margin: "0 0 4px" }}>{RULE_STATUS[record.status]}</Text>
      <Heading as="h2" style={{ ...text, fontSize: "20px", fontWeight: 700, margin: "0 0 8px" }}>{record.title}</Heading>
      <Text style={text}>{record.summary_plain}</Text>
      {date && <Text style={small}>Effective date: {date}</Text>}
    </>
  );
}

export function Item({ item, profile }: { item: AlertItem; profile: BusinessProfile }) {
  const { applicability, record } = item;
  return (
    <Section style={{ borderTop: `1px solid ${color.line}`, padding: "20px 0 8px" }}>
      {item.kind === "lawsuit" ? <Lawsuit record={item.record} profile={profile} /> : <Rule record={item.record} />}
      <Sources sources={record.sources} />
      <Section style={{ backgroundColor: color.tealTint, borderLeft: `4px solid ${color.teal}`, padding: "14px 16px" }}>
        <Text style={{ ...label, color: color.teal, margin: "0 0 4px" }}>How this applies to you</Text>
        <Text lang={applicability.language} style={{ ...text, margin: 0 }}>{applicability.why_it_matters}</Text>
      </Section>
      <Text style={label}>What to check</Text>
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
