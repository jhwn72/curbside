// Calendar rules in Orange County time. Intl handles daylight saving.
import { createHash } from "node:crypto";
import type { AlertEmailInput } from "@curbside/shared";

export type AlertKind = AlertEmailInput["kind"];

export const hoursBefore = (date: Date, hours: number) => new Date(date.getTime() - hours * 3_600_000);

/** YYYY-MM-DD in Orange County. */
export const pacificDay = (date: Date) => date.toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });

const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

function pacificMonday(date: Date): string {
  const today = pacificDay(date);
  const monday = new Date(`${today}T00:00:00Z`);
  monday.setUTCDate(monday.getUTCDate() - ((weekday(today) + 6) % 7));
  return monday.toISOString().slice(0, 10);
}

/** Any time on Monday from 8am Pacific, so a server that was down at 8 still sends later that day. */
export function weeklyIsDue(now: Date): boolean {
  const hour = Number(now.toLocaleString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", hourCycle: "h23" }));
  return weekday(pacificDay(now)) === 1 && hour >= 8;
}

/** One key per email an owner may get: first alert once, instant once a day, weekly once a week. */
export function dedupeKey(kind: AlertKind, businessId: string, now: Date): string {
  if (kind === "first") return `first:${businessId}`;
  return kind === "instant" ? `instant:${businessId}:${pacificDay(now)}` : `weekly:${businessId}:${pacificMonday(now)}`;
}

/** The same on every server, so Resend drops the second copy. Hashed, so Resend isn't given our business ids. */
export const idempotencyKey = (key: string) => `curbside-${createHash("sha256").update(key).digest("hex")}`;
