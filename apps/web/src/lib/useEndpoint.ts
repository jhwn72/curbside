// One GET endpoint as React state. The caller is identified by the onboarding session cookie
// (same-origin fetch sends it), never by an id in the URL.
import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { getJson, type ApiResult } from "./api";

export type Loadable<T> = ApiResult<T> | { state: "loading" } | { state: "skipped" };

/**
 * `path` null means "not yet" (no profile): the state is "skipped".
 * `key` refetches the same path when something it depends on changes (e.g. the profile was saved).
 */
export function useEndpoint<T>(path: string | null, key?: unknown): [Loadable<T>, Dispatch<SetStateAction<Loadable<T>>>, () => void] {
  const [res, setRes] = useState<Loadable<T>>({ state: path ? "loading" : "skipped" });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) {
      setRes({ state: "skipped" });
      return;
    }
    let live = true;
    setRes({ state: "loading" });
    getJson<T>(path).then((r) => live && setRes(r));
    return () => {
      live = false;
    };
  }, [path, key, tick]);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  return [res, setRes, reload];
}
