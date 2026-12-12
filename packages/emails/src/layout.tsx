import * as React from "react";
import { Body, Container, Head, Heading, Hr, Html, Link, Preview, Section, Text } from "react-email";
import { BRAND } from "@curbside/shared";
import { STRINGS, type Locale } from "./strings";

// Warm paper, navy text, teal for "you", amber for recent suits. No red (brief, section 7).
export const color = {
  ground: "#FAF6EF", card: "#FFFFFF", ink: "#14213D", soft: "#46515B",
  teal: "#0F6B63", tealTint: "#E8F3F1", amber: "#8A5300", line: "#E3DCD0",
};
const font = '-apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif';
export const text = { color: color.ink, fontFamily: font, fontSize: "17px", lineHeight: "26px", margin: "0 0 12px" };
export const small = { ...text, color: color.soft, fontSize: "15px", lineHeight: "23px" };
export const link = { color: color.teal, textDecoration: "underline" };

type Props = {
  locale: Locale;
  preview: string;
  heading: string;
  businessName?: string;
  unsubscribeUrl: string;
  deleteUrl: string;
  children: React.ReactNode;
};

export function Layout({ locale, preview, heading, businessName, unsubscribeUrl, deleteUrl, children }: Props) {
  const t = STRINGS[locale];
  return (
    <Html lang={locale}>
      <Head />
      <Preview>{preview}</Preview>
      <Body style={{ backgroundColor: color.ground, margin: 0, padding: "24px 12px" }}>
        {/* Gmail drops the html tag, so the language is repeated here. Korean breaks lines between words, not inside them. */}
        <Container lang={locale} style={{ maxWidth: "600px", margin: "0 auto", ...(locale === "ko" && { wordBreak: "keep-all" }) }}>
          <Text style={{ ...text, fontWeight: 700 }}>{BRAND.name}</Text>
          <Section style={{ backgroundColor: color.card, border: `1px solid ${color.line}`, borderRadius: "12px", padding: "28px 24px" }}>
            <Heading as="h1" style={{ ...text, fontSize: "25px", lineHeight: "32px", fontWeight: 700, margin: "0 0 14px" }}>
              {heading}
            </Heading>
            {children}
          </Section>
          <Section style={{ padding: "20px 4px 0" }}>
            <Text style={small}>{t.notLegalAdvice}</Text>
            <Hr style={{ borderColor: color.line, margin: "16px 0" }} />
            <Text style={small}>{t.whyYouGetThis(businessName)}</Text>
            <Text style={small}>
              <Link href={unsubscribeUrl} style={link}>{t.unsubscribe}</Link>
              {" | "}
              <Link href={deleteUrl} style={link}>{t.deleteData}</Link>
            </Text>
          </Section>
        </Container>
      </Body>
    </Html>
  );
}
