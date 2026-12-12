import * as React from "react";
import { Heading, Text } from "react-email";
import type { AlertEmailInput } from "@curbside/shared";
import { buildSubject } from "./format";
import { Item } from "./items";
import { Layout, text } from "./layout";
import { matchLocale, STRINGS } from "./strings";

type Props = { input: AlertEmailInput };

const localeOf = (input: AlertEmailInput) => matchLocale(input.profile.owner_language);

function Shell({ input, heading, intro, children }: Props & { heading: string; intro: string; children?: React.ReactNode }) {
  return (
    <Layout
      locale={localeOf(input)}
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
  items.map((item) => <Item key={item.record.id} item={item} profile={input.profile} locale={localeOf(input)} />);

/** Sent once, right after the owner confirms their email. */
export function FirstAlert({ input }: Props) {
  const t = STRINGS[localeOf(input)];
  return (
    <Shell input={input} heading={t.firstHeading} intro={input.items.length ? t.firstIntro : t.firstEmpty}>
      <Items input={input} />
    </Shell>
  );
}

/** Sent when a new record closely matches. At most one a day per business. */
export function InstantAlert({ input }: Props) {
  return (
    <Shell input={input} heading={buildSubject(input)} intro={STRINGS[localeOf(input)].instantIntro}>
      <Items input={input} />
    </Shell>
  );
}

/** Sent Monday mornings. Suits and rule updates get their own sections. */
export function WeeklySummary({ input }: Props) {
  const t = STRINGS[localeOf(input)];
  const groups = [
    { title: t.weeklySuits, items: input.items.filter((i) => i.kind === "lawsuit") },
    { title: t.weeklyRules, items: input.items.filter((i) => i.kind === "rule") },
  ].filter((g) => g.items.length);
  return (
    <Shell input={input} heading={t.weeklyHeading} intro={groups.length ? t.weeklyIntro : t.weeklyEmpty}>
      {groups.map((g) => (
        <React.Fragment key={g.title}>
          <Heading as="h2" style={{ ...text, fontSize: "18px", fontWeight: 700, margin: "20px 0 12px" }}>{g.title}</Heading>
          <Items input={input} items={g.items} />
        </React.Fragment>
      ))}
    </Shell>
  );
}
