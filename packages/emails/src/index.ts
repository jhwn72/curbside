import * as React from "react";
import { render, toPlainText } from "react-email";
import type { AlertEmailInput } from "@curbside/shared";
import { buildSubject } from "./format.ts";
import { FirstAlert, InstantAlert, WeeklySummary } from "./templates.tsx";

export type { AlertEmailInput } from "@curbside/shared";
export { findProblems } from "./check.ts";
export { placeholderInput } from "./placeholders.ts";

export type RenderedEmail = { subject: string; html: string; text: string };

const templates = { first: FirstAlert, instant: InstantAlert, weekly: WeeklySummary };

/** Turns one alert into a subject, an HTML body and a plain-text body. */
export async function renderAlertEmail(input: AlertEmailInput): Promise<RenderedEmail> {
  const html = await render(React.createElement(templates[input.kind], { input }));
  return { subject: buildSubject(input), html, text: toPlainText(html) };
}
