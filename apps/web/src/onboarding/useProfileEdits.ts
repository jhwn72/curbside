// Saving what the owner adds after the ramble (brief 3.1): the one follow-up answer and field
// corrections. Kept apart from Onboarding.tsx's markup; the component decides what to show.
import { useCallback, useState } from "react";
import { sendJson } from "@/lib/api";
import type { PartialProfile } from "./extract";
import { readPath, writePath } from "./fields";

type SetProfile = (p: PartialProfile | ((p: PartialProfile) => PartialProfile)) => void;

export function useProfileEdits(profile: PartialProfile, setProfile: SetProfile) {
  /** Field paths the owner changed by hand (shown as edited on the card). */
  const [edited, setEdited] = useState<Set<string>>(new Set());
  const clearEdited = useCallback(() => setEdited(new Set()), []);

  /**
   * POST /v1/onboard/followup. True when the question is settled: answered now, or already
   * answered before (409). There is one follow-up only, so either way it goes away.
   */
  const sendFollowup = useCallback(
    async (answer: string): Promise<boolean> => {
      if (!profile.id) return false;
      const res = await sendJson<{ profile: PartialProfile; missing_fields: string[] }>("/v1/onboard/followup", "POST", {
        profile_id: profile.id,
        text: answer,
      });
      if (res.state === "ok") setProfile(res.data.profile);
      return res.state === "ok" || (res.state === "error" && res.status === 409);
    },
    [profile.id, setProfile],
  );

  /**
   * One correction: shown at once, then PATCH /v1/profile. The server's answer (re-geocoded if the
   * address changed) wins; on failure the old value comes back. Resolves to what happened.
   */
  const saveEdit = useCallback(
    async (path: string, value: unknown): Promise<"saved" | "failed" | "local"> => {
      const before = profile;
      setProfile((p) => writePath(p, path, value));
      setEdited((s) => new Set(s).add(path));
      if (!profile.id) return "local";
      const res = await sendJson<{ profile: PartialProfile }>("/v1/profile", "PATCH", writePath({}, path, value));
      if (res.state === "ok") {
        setProfile(res.data.profile);
        return "saved";
      }
      setProfile(before);
      setEdited((s) => {
        const n = new Set(s);
        if (readPath(before, path) === undefined) n.delete(path);
        return n;
      });
      return "failed";
    },
    [profile, setProfile],
  );

  return { edited, clearEdited, sendFollowup, saveEdit };
}
