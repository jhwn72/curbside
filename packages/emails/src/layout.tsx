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
const font = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Helvetica Neue", "Segoe UI", system-ui, sans-serif';
export const text = { color: color.ink, fontFamily: font, fontSize: "17px", lineHeight: "1.55", margin: 0 };
export const small = { ...text, color: color.muted, fontSize: "15px", lineHeight: "1.5" };
export const lede = { ...text, color: color.soft, fontSize: "20px", lineHeight: "1.5" };
export const title = { ...text, fontSize: "28px", lineHeight: "1.2", fontWeight: 400, letterSpacing: "-0.01em" };
const quietLink = { color: color.muted, textDecoration: "underline" };

const PHONE = "@media (max-width: 480px) { .hero { font-size: 34px !important; } }";

export const Card = ({ children }: { children: React.ReactNode }) => (
  <Section
    style={{
      backgroundColor: color.card, borderRadius: "28px", padding: "28px 24px", marginTop: "16px",
      // Inline-block children and rounded corners need a separate border model.
      borderCollapse: "separate", boxShadow: "inset 0 1px 0 #fff, 0 10px 30px rgba(60, 40, 20, .08)",
    }}
  >
    {children}
  </Section>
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
        {/* Gmail drops the html tag, so the language is repeated here. Korean breaks lines between words, not inside them. */}
        <Container lang={locale} style={{ maxWidth: "600px", margin: "0 auto", ...(locale === "ko" && { wordBreak: "keep-all" }) }}>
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
            <Text style={{ ...small, marginTop: "14px" }}>
              <Link href={unsubscribeUrl} style={quietLink}>{t.unsubscribe}</Link>
              {" "}
              <Link href={deleteUrl} style={quietLink}>{t.deleteData}</Link>
            </Text>
          </Section>
        </Container>
      </Body>
    </Html>
  );
}
