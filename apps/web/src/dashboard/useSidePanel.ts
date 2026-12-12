// Data for the side pane (brief 3.2). Every request rides on the onboarding session cookie.
import { useCallback } from "react";
import type { RuleChange } from "@curbside/shared";
import { sendJson } from "@/lib/api";
import { useEndpoint } from "@/lib/useEndpoint";
import type { Checklist, ChecklistItem, HelpProgram } from "./feed";

/** The ranked checklist and the "I checked this" toggle (optimistic, rolled back on failure). */
export function useChecklist(signedIn: boolean, key?: unknown) {
  const [res, setRes] = useEndpoint<Checklist>(signedIn ? "/v1/checklist" : null, key);

  const patchItem = useCallback(
    (itemKey: string, next: Pick<ChecklistItem, "checked" | "checked_at">) =>
      setRes((res) =>
        res.state === "ok"
          ? { state: "ok", data: { ...res.data, items: res.data.items.map((x) => (x.item_key === itemKey ? { ...x, ...next } : x)) } }
          : res,
      ),
    [setRes],
  );

  /** Resolves false when the server didn't save it (the row is already rolled back). */
  const toggle = useCallback(
    async (itemKey: string, checked: boolean): Promise<boolean> => {
      patchItem(itemKey, { checked });
      const r = await sendJson<{ checked: boolean; checked_at?: string }>("/v1/checklist", "PATCH", { item_key: itemKey, checked });
      if (r.state === "ok") {
        patchItem(itemKey, { checked: r.data.checked, checked_at: r.data.checked_at });
        return true;
      }
      patchItem(itemKey, { checked: !checked });
      return false;
    },
    [patchItem],
  );

  return { checklist: res, toggle };
}

/** Rule changes for the signed-in business (Jerry's src/rules). */
export function useRules(signedIn: boolean, key?: unknown) {
  return useEndpoint<{ rules: RuleChange[] }>(signedIn ? "/v1/rules?relevant=1" : null, key)[0];
}

/** Help programs that fit the signed-in business, with "Check whether ..." notes (Jerry's src/programs). */
export function useHelp(signedIn: boolean, key?: unknown) {
  return useEndpoint<{ programs: HelpProgram[] }>(signedIn ? "/v1/programs?relevant=1" : null, key)[0];
}
