import * as React from "react";
import { render, toPlainText } from "react-email";
import type { AlertEmailInput } from "@curbside/shared";
import { buildSubject } from "./format";
import type { SourceLists } from "./items";
import { addOutlook, trim } from "./layout";
import { FirstAlert, InstantAlert, WeeklySummary } from "./templates";

export type { AlertEmailInput } from "@curbside/shared";
export { findProblems } from "./check";
export { placeholderInput } from "./placeholders";

export type RenderOptions = {
  dashboardUrl?: string;
  /** By record id: the list each applicability check's source_index counts into. Without a list, that record's checks show no link. */
  applicabilitySources?: SourceLists;
};
export type RenderedEmail = { subject: string; html: string; text: string };

const templates = { first: FirstAlert, instant: InstantAlert, weekly: WeeklySummary };

/** Turns one alert into a subject, an HTML body and a plain-text body. With `dashboardUrl` it gets a button that opens the dashboard. */
export async function renderAlertEmail(input: AlertEmailInput, options: RenderOptions = {}): Promise<RenderedEmail> {
  const html = addOutlook(trim(await render(React.createElement(templates[input.kind], { input, ...options }))));
  return { subject: buildSubject(input), html, text: toPlainText(html) };
}
