// The one place alerts reach into packages/emails. If apps/api ever lists @curbside/emails as a
// dependency, change this path to "@curbside/emails".
import type { AlertEmailInput, LawsuitRecord } from "@curbside/shared";
import type { AppContext } from "../context.js";
import { renderAlertEmail } from "../../../../packages/emails/index.js";

export { findProblems, placeholderInput } from "../../../../packages/emails/index.js";

/** Record id -> the list its checks count into (sourcesFor in ../applicability). It can differ from record.sources. */
export type CheckSources = Record<string, LawsuitRecord["sources"]>;

/** One alert ready to send: what goes in it, and where its checks link to. */
export type Alert = { input: AlertEmailInput; applicabilitySources?: CheckSources };

/** Renders every alert, sent or previewed. */
export function renderEmail({ env }: AppContext, { input, applicabilitySources }: Alert) {
  const dashboardUrl = `${env.PUBLIC_WEB_URL.replace(/\/+$/, "")}/#/map`;
  return renderAlertEmail(input, { dashboardUrl, applicabilitySources });
}
