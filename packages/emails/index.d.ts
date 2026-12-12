import type { AlertEmailInput } from "@curbside/shared";

export type { AlertEmailInput } from "@curbside/shared";
export type RenderedEmail = { subject: string; html: string; text: string };
export declare function renderAlertEmail(input: AlertEmailInput): Promise<RenderedEmail>;
export declare function findProblems(input: AlertEmailInput): string[];
export declare function placeholderInput(kind: AlertEmailInput["kind"]): AlertEmailInput;
