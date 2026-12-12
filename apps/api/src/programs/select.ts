import type { BusinessProfile } from "@curbside/shared";
import type { HelpProgram } from "./types.js";

export type ProgramForOwner = {
  program: HelpProgram;
  /** Plain "Check whether ..." lines for what the profile can't answer. Never says the owner qualifies. */
  notes: string[];
};

const same = (a: string, b: string) => a.replace(/,.*$/, "").trim().toLowerCase() === b.trim().toLowerCase();
const note = (check: string) => `Check whether ${check.trim().replace(/^check whether\s+/i, "").replace(/\.$/, "")}.`;

/** Programs for one owner: hides those a known fact rules out, and adds a note for each fact we don't know. */
export function programsFor(profile: BusinessProfile, programs: HelpProgram[]): ProgramForOwner[] {
  return programs.flatMap((program) => {
    const { max_employees, owns_building, other_checks } = program.eligibility;
    const notes: string[] = [];

    if (program.city) {
      if (!profile.city) notes.push(note(`your business is in ${program.city}`));
      else if (!same(profile.city, program.city)) return [];
    }
    if (program.open_not_stated) notes.push(note("it is still taking applications"));
    if (max_employees) {
      const over = profile.employees !== undefined && profile.employees > max_employees.limit;
      if (over && max_employees.only_test) return [];
      if (over || profile.employees === undefined) notes.push(note(max_employees.check));
    }
    if (owns_building !== undefined) {
      if (profile.owns_building == null) notes.push(note(owns_building ? "you need to own the building to apply" : "this is only for businesses that rent"));
      else if (profile.owns_building !== owns_building) return [];
    }
    return [{ program, notes: [...notes, ...other_checks.map(note)] }];
  });
}
