import type { AlertEmailInput, LawsuitRecord } from "@curbside/shared";

export type { AlertEmailInput } from "@curbside/shared";
export type RenderOptions = {
  dashboardUrl?: string;
  /** By record id: the list each applicability check's source_index counts into. Without a list, that record's checks show no link. */
  applicabilitySources?: Record<string, LawsuitRecord["sources"]>;
};
export type RenderedEmail = { subject: string; html: string; text: string };
export declare function renderAlertEmail(input: AlertEmailInput, options?: RenderOptions): Promise<RenderedEmail>;
export declare function findProblems(input: AlertEmailInput, options?: RenderOptions): string[];
export declare function placeholderInput(kind: AlertEmailInput["kind"]): AlertEmailInput;
