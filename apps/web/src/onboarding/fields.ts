// Which BusinessProfile fields the profile card shows, in order, and how to read/write them.
import type { MessageKey } from "@/i18n/en";
import type { PartialProfile } from "./extract";

export type FieldKind = "text" | "number" | "bool" | "type" | "langs" | "lang" | "url";
export type Group = "g.basics" | "g.building" | "g.online" | "g.people";
export type FieldDef = { path: string; label: MessageKey; group: Group; kind: FieldKind };

export const FIELDS: FieldDef[] = [
  { path: "name", label: "f.name", group: "g.basics", kind: "text" },
  { path: "business_type", label: "f.type", group: "g.basics", kind: "type" },
  { path: "address", label: "f.address", group: "g.basics", kind: "text" },
  { path: "city", label: "f.city", group: "g.basics", kind: "text" },
  { path: "zip", label: "f.zip", group: "g.basics", kind: "text" },
  { path: "years_open", label: "f.years_open", group: "g.basics", kind: "number" },
  { path: "employees", label: "f.employees", group: "g.basics", kind: "number" },
  { path: "owns_building", label: "f.owns_building", group: "g.building", kind: "bool" },
  { path: "facility.customer_parking.has_lot", label: "f.parking_lot", group: "g.building", kind: "bool" },
  { path: "facility.customer_parking.spaces", label: "f.parking_spaces", group: "g.building", kind: "number" },
  { path: "facility.customer_parking.shared_lot", label: "f.parking_shared", group: "g.building", kind: "bool" },
  { path: "facility.entrance.steps", label: "f.entrance_steps", group: "g.building", kind: "bool" },
  { path: "facility.entrance.ramp", label: "f.entrance_ramp", group: "g.building", kind: "bool" },
  { path: "facility.entrance.door_type", label: "f.door_type", group: "g.building", kind: "text" },
  { path: "facility.customer_restroom", label: "f.restroom", group: "g.building", kind: "bool" },
  { path: "facility.seating.indoor_seats", label: "f.indoor_seats", group: "g.building", kind: "number" },
  { path: "facility.seating.outdoor_seating", label: "f.outdoor_seating", group: "g.building", kind: "bool" },
  { path: "facility.seating.counter_service", label: "f.counter_service", group: "g.building", kind: "bool" },
  { path: "facility.sales_counter", label: "f.sales_counter", group: "g.building", kind: "bool" },
  { path: "facility.fitting_rooms", label: "f.fitting_rooms", group: "g.building", kind: "bool" },
  { path: "facility.pool_or_spa", label: "f.pool_spa", group: "g.building", kind: "bool" },
  { path: "facility.lodging_rooms", label: "f.lodging_rooms", group: "g.building", kind: "number" },
  { path: "casp_inspected", label: "f.casp", group: "g.building", kind: "bool" },
  { path: "online.website_url", label: "f.website", group: "g.online", kind: "url" },
  { path: "online.online_ordering", label: "f.online_ordering", group: "g.online", kind: "bool" },
  { path: "online.booking", label: "f.booking", group: "g.online", kind: "bool" },
  { path: "languages", label: "f.languages", group: "g.people", kind: "langs" },
  { path: "owner_language", label: "f.owner_language", group: "g.people", kind: "lang" },
];

export const GROUPS: Group[] = ["g.basics", "g.building", "g.online", "g.people"];

export { BUSINESS_TYPES } from "@curbside/shared";

/** undefined = not arrived yet; null = arrived but unknown ("Not sure"). */
export function readPath(p: PartialProfile, path: string): unknown {
  let cur: unknown = p;
  for (const part of path.split(".")) {
    if (cur === null) return null;
    if (cur === undefined || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

export function writePath(p: PartialProfile, path: string, value: unknown): PartialProfile {
  const parts = path.split(".");
  const root: Record<string, unknown> = { ...(p as Record<string, unknown>) };
  let cur = root;
  for (let i = 0; i < parts.length - 1; i++) {
    const next = cur[parts[i]];
    cur[parts[i]] = next && typeof next === "object" ? { ...(next as object) } : {};
    cur = cur[parts[i]] as Record<string, unknown>;
  }
  cur[parts[parts.length - 1]] = value;
  return root as PartialProfile;
}

/** The phrase a field came from: exact path first, then its parents ("facility.customer_parking"). */
export function quoteFor(p: PartialProfile, path: string): string | undefined {
  const q = p.source_quotes ?? {};
  const parts = path.split(".");
  for (let n = parts.length; n > 0; n--) {
    const key = parts.slice(0, n).join(".");
    if (q[key]) return q[key];
  }
  return undefined;
}

/** Rows that make no sense given another answer (no lot → no "spaces") are hidden. */
export function isHidden(p: PartialProfile, path: string): boolean {
  if (path === "facility.customer_parking.spaces" || path === "facility.customer_parking.shared_lot") {
    return readPath(p, "facility.customer_parking.has_lot") === false;
  }
  return false;
}

/** The source_quotes key a field's phrase is stored under (the field itself or a parent). */
export function quoteKeyFor(p: PartialProfile, path: string): string | undefined {
  const q = p.source_quotes ?? {};
  const parts = path.split(".");
  for (let n = parts.length; n > 0; n--) {
    const key = parts.slice(0, n).join(".");
    if (q[key]) return key;
  }
  return undefined;
}

/** Arrived but unknown: shown in the "Not sure yet" group, never guessed. */
export const isUnknownValue = (v: unknown) => v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);
