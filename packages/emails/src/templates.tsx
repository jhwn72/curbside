import * as React from "react";
import { Heading, Section, Text } from "react-email";
import type { AlertEmailInput } from "@curbside/shared";
import { buildSubject } from "./format";
import { Item, type SourceLists } from "./items";
import { Layout, lede, title } from "./layout";
import { matchLocale, STRINGS } from "./strings";

type Props = { input: AlertEmailInput; dashboardUrl?: string; applicabilitySources?: SourceLists };

const localeOf = (input: AlertEmailInput) => matchLocale(input.profile.owner_language);

function Shell({ input, dashboardUrl, heading, intro, children }: Props & { heading: string; intro: string; children?: React.ReactNode }) {
  return (
    <Layout
      locale={localeOf(input)}
      preview={buildSubject(input)}
      heading={heading}
      intro={
        <>
          <Text style={lede}>{intro}</Text>
          {input.radius_note && <Text style={{ ...lede, marginTop: "12px" }}>{input.radius_note}</Text>}
        </>
      }
      dashboardUrl={dashboardUrl}
      businessName={input.profile.name}
      unsubscribeUrl={input.unsubscribe_url}
      deleteUrl={input.delete_url}
    >
      {children}
    </Layout>
  );
}

const Items = ({ input, items = input.items, applicabilitySources }: Props & { items?: AlertEmailInput["items"] }) =>
  items.map((item) => <Item key={item.record.id} item={item} checkSources={applicabilitySources?.[item.record.id]} profile={input.profile} locale={localeOf(input)} level={input.kind === "weekly" ? "h3" : "h2"} />);

/** Sent once, right after the owner confirms their email. */
export function FirstAlert({ input, dashboardUrl, applicabilitySources }: Props) {
  const t = STRINGS[localeOf(input)];
  return (
    <Shell input={input} dashboardUrl={dashboardUrl} heading={t.firstHeading} intro={input.items.length ? t.firstIntro : t.firstEmpty}>
      <Items input={input} applicabilitySources={applicabilitySources} />
    </Shell>
  );
}

/** Sent when a new record closely matches. At most one a day per business. */
export function InstantAlert({ input, dashboardUrl, applicabilitySources }: Props) {
  return (
    <Shell input={input} dashboardUrl={dashboardUrl} heading={buildSubject(input)} intro={STRINGS[localeOf(input)].instantIntro}>
      <Items input={input} applicabilitySources={applicabilitySources} />
    </Shell>
  );
}

/** Sent Monday mornings. Suits and rule updates get their own sections. */
export function WeeklySummary({ input, dashboardUrl, applicabilitySources }: Props) {
  const t = STRINGS[localeOf(input)];
  const groups = [
    { title: t.weeklySuits, items: input.items.filter((i) => i.kind === "lawsuit") },
    { title: t.weeklyRules, items: input.items.filter((i) => i.kind === "rule") },
  ].filter((g) => g.items.length);
  return (
    <Shell input={input} dashboardUrl={dashboardUrl} heading={t.weeklyHeading} intro={groups.length ? t.weeklyIntro : t.weeklyEmpty}>
      {groups.map((g) => (
        <React.Fragment key={g.title}>
          <Section style={{ padding: "32px 12px 4px" }}>
            <Heading as="h2" style={title}>{g.title}</Heading>
          </Section>
          <Items input={input} items={g.items} applicabilitySources={applicabilitySources} />
        </React.Fragment>
      ))}
    </Shell>
  );
}
