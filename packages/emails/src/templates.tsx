import * as React from "react";
import { Heading, Text } from "react-email";
import { BRAND, type AlertEmailInput } from "@curbside/shared";
import { buildSubject } from "./format.ts";
import { Item } from "./items.tsx";
import { Layout, text } from "./layout.tsx";

type Props = { input: AlertEmailInput };

function Shell({ input, heading, intro, children }: Props & { heading: string; intro: string; children?: React.ReactNode }) {
  return (
    <Layout
      preview={buildSubject(input)}
      heading={heading}
      businessName={input.profile.name}
      unsubscribeUrl={input.unsubscribe_url}
      deleteUrl={input.delete_url}
    >
      <Text style={text}>{intro}</Text>
      {input.radius_note && <Text style={text}>{input.radius_note}</Text>}
      {children}
    </Layout>
  );
}

const Items = ({ input, items = input.items }: Props & { items?: AlertEmailInput["items"] }) =>
  items.map((item) => <Item key={item.record.id} item={item} profile={input.profile} />);

/** Sent once, right after the owner confirms their email. */
export function FirstAlert({ input }: Props) {
  return (
    <Shell
      input={input}
      heading={`Your first ${BRAND.name} alert`}
      intro={
        input.items.length
          ? "Thanks for telling us about your business. Here is what we found that matters to you, and what to check."
          : "Thanks for telling us about your business. Nothing in our records closely matches it right now. We'll keep watching."
      }
    >
      <Items input={input} />
    </Shell>
  );
}

/** Sent when a new record closely matches. At most one a day per business. */
export function InstantAlert({ input }: Props) {
  return (
    <Shell input={input} heading={buildSubject(input)} intro="This is new in our records and matches what you told us about your business.">
      <Items input={input} />
    </Shell>
  );
}

/** Sent Monday mornings. Suits and rule updates get their own sections. */
export function WeeklySummary({ input }: Props) {
  const groups = [
    { title: "Suits against businesses like yours", items: input.items.filter((i) => i.kind === "lawsuit") },
    { title: "Rule updates", items: input.items.filter((i) => i.kind === "rule") },
  ].filter((g) => g.items.length);
  return (
    <Shell
      input={input}
      heading="Your weekly summary"
      intro={groups.length ? "Here is what's new for your business this week." : "Nothing new matched your business this week. We'll keep watching."}
    >
      {groups.map((g) => (
        <React.Fragment key={g.title}>
          <Heading as="h2" style={{ ...text, fontSize: "18px", fontWeight: 700, margin: "20px 0 12px" }}>{g.title}</Heading>
          <Items input={input} items={g.items} />
        </React.Fragment>
      ))}
    </Shell>
  );
}
