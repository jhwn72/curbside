// The first alert (brief 3.1, 7): generated once by POST /v1/alerts/send-first (Jerry's src/alerts)
// when the owner arrives from the magic link. 404 (route not on this server, or not_ready) and 422 (nothing to
// send yet) both mean "no first alert yet": the UI says so and never shows an email that wasn't made.
import { useCallback, useEffect, useRef, useState } from "react";
import { sendJson, type ApiResult } from "@/lib/api";

export type FirstAlert = { status: string; subject: string; html: string; text?: string };
export type FirstAlertState = ApiResult<FirstAlert> | { state: "loading" } | { state: "none_yet" };

export function useFirstAlert() {
  const [res, setRes] = useState<FirstAlertState>({ state: "loading" });
  const asked = useRef(false);

  const send = useCallback(() => {
    setRes({ state: "loading" });
    sendJson<FirstAlert>("/v1/alerts/send-first", "POST", {}).then((r) =>
      setRes(r.state === "not_built" || (r.state === "error" && r.status === 422) ? { state: "none_yet" } : r),
    );
  }, []);

  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    send();
  }, [send]);

  return { res, retry: send };
}

/** Links inside the previewed email open in a new tab instead of inside the frame. */
export function withBaseTarget(html: string): string {
  const base = '<base target="_blank">';
  return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + base) : base + html;
}
