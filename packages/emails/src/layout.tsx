import * as React from "react";
import { Body, Button, Container, Head, Heading, Html, Link, Preview, Section, Text } from "react-email";
import { BRAND } from "@curbside/shared";
import { STRINGS, type Locale } from "./strings";

// Clear Day for email. Values are from apps/web/src/design/tokens.css, following "Email design" in
// docs/JERRY.md. Email apps can't blend see-through colors reliably, so tints are the token already mixed over the card.
export const color = {
  ground: "#F3EEE6", card: "#FFFBF5",
  ink: "#14233C", soft: "#3B4A61", muted: "#536178",
  you: "#0F766E", youText: "#0B5F59", youTint: "#E2EBE5",
  recent: "#F5A524", recentText: "#8A5300", recentTint: "#FDEDD4",
  fill: "#F1EEEA", hairline: "#E3E1DF",
};
// Set once on the container and inherited: repeating it everywhere pushes a long email past Gmail's 102 KB.
const font = "-apple-system, Segoe UI, system-ui, sans-serif";
export const text = { color: color.ink, fontSize: "17px", lineHeight: "1.55", margin: 0 };
export const small = { ...text, color: color.muted, fontSize: "15px", lineHeight: "1.5" };
export const lede = { ...text, color: color.soft, fontSize: "20px", lineHeight: "1.5" };
export const title = { ...text, fontSize: "28px", lineHeight: "1.2", fontWeight: 400, letterSpacing: "-0.01em" };
// The padding makes each link tall enough to tap without hitting the other.
const quietLink = { color: color.muted, display: "inline-block", padding: "12px 12px 12px 0", textDecoration: "underline" };

const PHONE = "@media (max-width: 480px) { .hero { font-size: 34px !important; } }";

/** Outlook for Windows ignores max-width and margins on tables, so it gets its own fixed-width table. index.ts puts these in. */
const OUTLOOK = {
  "mso-start": '<table role="presentation" align="center" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td>',
  "mso-end": "</td></tr></table>",
};
const OutlookOnly = ({ name }: { name: keyof typeof OUTLOOK }) => <i className={name} />;
export const outlookOnly = (html: string) => `<!--[if mso]>${html}<![endif]-->`;

/** Drops what React Email repeats and no email app needs, so a weekly email of 8 items stays under Gmail's 102 KB. */
export const trim = (html: string) =>
  html.replace(/;margin-(top|right|bottom|left):0(?=[;"])|text-decoration-line:none;| data-id="__react-email-column"|<!-- -->|(?<=<tr) style="width:100%"|<\/?tbody>/g, "");

export function addOutlook(html: string): string {
  // Without this, Outlook for Windows can fall back to Times New Roman.
  const fonts = outlookOnly('<style>table, td, p, a, span, h1, h2, h3 { font-family: "Segoe UI", Arial, sans-serif !important; }</style>');
  return Object.entries(OUTLOOK).reduce(
    (all, [name, table]) => all.replace(`<i class="${name}"></i>`, outlookOnly(table)),
    html.replace("</head>", `${fonts}</head>`),
  );
}

/** A filled, rounded area. The gap above it is padding, because Outlook for Windows drops a table's margin. */
export const Box = ({ gap, style, children }: { gap: string; style: React.CSSProperties; children: React.ReactNode }) => (
  <Section style={{ paddingTop: gap }}>
    {/* Rounded corners need a separate border model. */}
    <Section style={{ ...style, borderCollapse: "separate" }}>{children}</Section>
  </Section>
);

export const Card = ({ children }: { children: React.ReactNode }) => (
  <Box
    gap="16px"
    style={{ backgroundColor: color.card, borderRadius: "28px", padding: "28px 24px", boxShadow: "inset 0 1px 0 #fff, 0 10px 30px rgba(60, 40, 20, .08)" }}
  >
    {children}
  </Box>
);

type Props = {
  locale: Locale;
  preview: string;
  heading: string;
  intro: React.ReactNode;
  businessName?: string;
  dashboardUrl?: string;
  unsubscribeUrl: string;
  deleteUrl: string;
  children: React.ReactNode;
};

export function Layout({ locale, preview, heading, intro, businessName, dashboardUrl, unsubscribeUrl, deleteUrl, children }: Props) {
  const t = STRINGS[locale];
  return (
    <Html lang={locale}>
      <Head>
        <meta name="color-scheme" content="light" />
        <meta name="supported-color-schemes" content="light" />
        <style>{PHONE}</style>
      </Head>
      <Preview>{preview}</Preview>
      <Body style={{ backgroundColor: color.ground, margin: 0, padding: "32px 12px 48px" }}>
        <OutlookOnly name="mso-start" />
        {/* Gmail drops the html tag, so the language is repeated here. Korean breaks lines between words, not inside them.
            A name or address too long for the screen breaks anywhere, so it can't push the email wider than a phone. */}
        <Container lang={locale} style={{ maxWidth: "600px", margin: "0 auto", fontFamily: font, wordBreak: locale === "ko" ? "keep-all" : "normal", overflowWrap: "anywhere" }}>
          <Section style={{ padding: "0 12px 16px" }}>
            <Text style={{ ...text, fontSize: "22px", fontWeight: 600, letterSpacing: "-0.02em" }}>{BRAND.name}</Text>
            <Heading as="h1" className="hero" style={{ ...title, fontSize: "44px", lineHeight: "1.1", margin: "40px 0 16px" }}>
              {heading}
            </Heading>
            {intro}
          </Section>
          {children}
          {dashboardUrl && (
            <Section style={{ padding: "28px 0 0", textAlign: "center" }}>
              <Button
                href={dashboardUrl}
                style={{
                  ...text, backgroundColor: color.ink, color: color.card, borderRadius: "999px",
                  fontSize: "18px", fontWeight: 500, lineHeight: "24px", padding: "16px 36px",
                }}
              >
                {t.openDashboard}
              </Button>
            </Section>
          )}
          <Section style={{ padding: "40px 12px 0" }}>
            <Text style={small}>{t.notLegalAdvice}</Text>
            <Text style={{ ...small, marginTop: "14px" }}>{t.whyYouGetThis(businessName)}</Text>
            <Text style={{ ...small, marginTop: "2px" }}>
              <Link href={unsubscribeUrl} style={quietLink}>{t.unsubscribe}</Link>
              {" "}
              <Link href={deleteUrl} style={quietLink}>{t.deleteData}</Link>
            </Text>
          </Section>
        </Container>
        <OutlookOnly name="mso-end" />
      </Body>
    </Html>
  );
}
