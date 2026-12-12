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
export function renderEmail({ env }: AppContext, { input, applicabilitySources = {} }: Alert) {
  const dashboardUrl = `${env.PUBLIC_WEB_URL.replace(/\/+$/, "")}/#/map`;
  // INTEGRATION: when renderAlertEmail accepts applicabilitySources, delete checksFromRecordSources and use:
  //   return renderAlertEmail(input, { dashboardUrl, applicabilitySources });
  return renderAlertEmail(checksFromRecordSources(input, applicabilitySources), { dashboardUrl });
}

/**
 * The templates look checks up in record.sources. Point each check at the same page there, or at
 * nothing: a check that cites an official rule page shows without its link rather than with a wrong one.
 */
function checksFromRecordSources(input: AlertEmailInput, lists: CheckSources): AlertEmailInput {
  const items = input.items.map((item) => {
    const list = lists[item.record.id];
    if (!list) return item;
    const checks = item.applicability.checks.map((check) => ({
      ...check,
      source_index: item.record.sources.findIndex((s) => s.url === list[check.source_index]?.url),
    }));
    return { ...item, applicability: { ...item.applicability, checks } };
  });
  return { ...input, items };
}
