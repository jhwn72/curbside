// Logic for the last onboarding steps (brief 3.1), apart from their markup in Finish.tsx:
// the "Is this you?" lookup and the magic-link request.
import { useCallback, useEffect, useRef, useState } from "react";
import type { LawsuitRecord } from "@curbside/shared";
import { sendJson } from "@/lib/api";
import type { PartialProfile } from "./extract";

type Source = LawsuitRecord["sources"][number];

export type Suggestion = {
  id: string;
  field: "address" | "online.website_url";
  value: string;
  candidate?: string;
  sources: Source[];
  confidence: number;
  status: "pending" | "confirmed" | "rejected";
};
export type LookupResult = {
  status: "one_match" | "several_matches" | "no_match" | "not_needed";
  suggestions: Suggestion[];
};
type Confirmed = { profile: PartialProfile; suggestion: Suggestion; missing_fields: string[] };

/** Runs POST /v1/onboard/lookup once per profile; `decide` confirms or dismisses one suggestion. */
export function useLookup(profileId: string, onProfile: (p: PartialProfile) => void) {
  const [state, setState] = useState<"loading" | "failed" | LookupResult>("loading");
  const asked = useRef<string | null>(null);

  useEffect(() => {
    if (asked.current === profileId) return;
    asked.current = profileId;
    sendJson<LookupResult>("/v1/onboard/lookup", "POST", { profile_id: profileId }).then((res) =>
      setState(res.state === "ok" ? res.data : "failed"),
    );
  }, [profileId]);

  /** Resolves false when the server didn't save the answer. */
  const decide = useCallback(
    async (s: Suggestion, accept: boolean): Promise<boolean> => {
      const res = await sendJson<Confirmed>("/v1/onboard/confirm-suggestion", "POST", {
        profile_id: profileId,
        suggestion_id: s.id,
        accept,
      });
      if (res.state !== "ok") return false;
      if (accept) onProfile(res.data.profile);
      // Accepting one value sets aside the other options for the same field (the API does the same).
      setState((prev) =>
        typeof prev !== "object"
          ? prev
          : {
              ...prev,
              suggestions: prev.suggestions.map((x) =>
                x.id === s.id ? res.data.suggestion : accept && x.field === s.field && x.status === "pending" ? { ...x, status: "rejected" } : x,
              ),
            },
      );
      return true;
    },
    [profileId, onProfile],
  );

  return { state, decide };
}

export type MagicLinkAnswer = { status: "sent" | "outbox" | "failed"; dev_link?: string };
export type MagicLinkState = "idle" | "busy" | "invalid" | "error" | MagicLinkAnswer;

export const looksLikeEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());

/** POST /v1/auth/magic-link with the alert choices. `sentTo` is the address the last request used. */
export function useMagicLink(profileId: string | undefined) {
  const [state, setState] = useState<MagicLinkState>("idle");
  const [sentTo, setSentTo] = useState("");

  const request = useCallback(
    async (email: string, prefs: { instant: boolean; weekly: boolean }) => {
      const value = email.trim();
      if (!looksLikeEmail(value)) return setState("invalid");
      if (!profileId) return;
      setState("busy");
      const res = await sendJson<MagicLinkAnswer>("/v1/auth/magic-link", "POST", {
        profile_id: profileId,
        email: value,
        alert_instant: prefs.instant,
        alert_weekly: prefs.weekly,
      });
      setSentTo(value);
      setState(res.state === "ok" ? res.data : "error");
    },
    [profileId],
  );

  return { state, sentTo, request };
}

/** The API builds the link from PUBLIC_WEB_URL; in dev keep it on this origin so the session cookie lands here. */
export function devLinkHere(link: string): string {
  try {
    const u = new URL(link);
    return `${location.origin}${u.pathname}${u.search}`;
  } catch {
    return link;
  }
}
