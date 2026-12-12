import * as React from "react";
import { render, toPlainText } from "react-email";
import type { AlertEmailInput } from "@curbside/shared";
import { buildSubject } from "./format";
import { FirstAlert, InstantAlert, WeeklySummary } from "./templates";

export type { AlertEmailInput } from "@curbside/shared";
export { findProblems } from "./check";
export { placeholderInput } from "./placeholders";

export type RenderOptions = { dashboardUrl?: string };
export type RenderedEmail = { subject: string; html: string; text: string };

const templates = { first: FirstAlert, instant: InstantAlert, weekly: WeeklySummary };

/** Turns one alert into a subject, an HTML body and a plain-text body. With `dashboardUrl` it gets a button that opens the dashboard. */
export async function renderAlertEmail(input: AlertEmailInput, { dashboardUrl }: RenderOptions = {}): Promise<RenderedEmail> {
  const html = await render(React.createElement(templates[input.kind], { input, dashboardUrl }));
  return { subject: buildSubject(input), html, text: toPlainText(html) };
}
