// The last steps of onboarding (brief 3.1): the "Is this you?" business lookup and the
// email + alert frequency step that sends the magic link.
import { useEffect, useId, useRef, useState } from "react";
import type { LawsuitRecord } from "@curbside/shared";
import { sendJson } from "@/lib/api";
import { useI18n } from "@/i18n";
import type { MessageKey } from "@/i18n/en";
import { Button, Field, Input, LoadingButton, Notice, Switch } from "@/components/ui";
import type { PartialProfile } from "./extract";

type Source = LawsuitRecord["sources"][number];

// ---------- "Is this you?" ----------

export type Suggestion = {
  id: string;
  field: "address" | "online.website_url";
  value: string;
  candidate?: string;
  sources: Source[];
  confidence: number;
  status: "pending" | "confirmed" | "rejected";
};
type LookupResult = {
  status: "one_match" | "several_matches" | "no_match" | "not_needed";
  suggestions: Suggestion[];
};
type Confirmed = { profile: PartialProfile; suggestion: Suggestion; missing_fields: string[] };

/** Runs POST /v1/onboard/lookup once, then shows each suggestion with its sources for the owner to confirm. */
export function Lookup({ profileId, onProfile }: { profileId: string; onProfile: (p: PartialProfile) => void }) {
  const { t } = useI18n();
  const titleId = useId();
  const [state, setState] = useState<"loading" | "failed" | LookupResult>("loading");
  const asked = useRef<string | null>(null);

  useEffect(() => {
    if (asked.current === profileId) return;
    asked.current = profileId;
    sendJson<LookupResult>("/v1/onboard/lookup", "POST", { profile_id: profileId }).then((res) =>
      setState(res.state === "ok" ? res.data : "failed"),
    );
  }, [profileId]);

  const decide = async (s: Suggestion, accept: boolean) => {
    const res = await sendJson<Confirmed>("/v1/onboard/confirm-suggestion", "POST", {
      profile_id: profileId,
      suggestion_id: s.id,
      accept,
    });
    if (res.state !== "ok" || typeof state !== "object") return false;
    if (accept) onProfile(res.data.profile);
    // Accepting one value sets aside the other options for the same field (the API does the same).
    setState({
      ...state,
      suggestions: state.suggestions.map((x) =>
        x.id === s.id ? res.data.suggestion : accept && x.field === s.field && x.status === "pending" ? { ...x, status: "rejected" } : x,
      ),
    });
    return true;
  };

  if (state === "loading") {
    return (
      <p className="cs-thinking text-body font-medium" role="status">
        {t("lookup.searching")}
      </p>
    );
  }
  if (state === "failed") return <Notice>{t("lookup.failed")}</Notice>;
  if (state.status === "not_needed") return null;
  if (!state.suggestions.length) return <Notice>{t("lookup.none")}</Notice>;

  return (
    <section aria-labelledby={titleId} className="cs-rise flex flex-col gap-3 rounded-banner border border-hairline bg-card p-5">
      <h3 id={titleId} className="text-[20px] font-semibold text-ink">
        {t("lookup.title")}
      </h3>
      <p className="text-[15px] leading-snug text-ink-soft">
        {t(state.status === "several_matches" ? "lookup.several" : "lookup.hint")}
      </p>
      <ul className="flex flex-col gap-3">
        {state.suggestions.map((s) => (
          <SuggestionRow key={s.id} s={s} onDecide={(accept) => decide(s, accept)} />
        ))}
      </ul>
    </section>
  );
}

function SuggestionRow({ s, onDecide }: { s: Suggestion; onDecide: (accept: boolean) => Promise<boolean> }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const label = t(s.field === "address" ? "f.address" : "f.website");
  const go = async (accept: boolean) => {
    setBusy(true);
    setFailed(!(await onDecide(accept)));
    setBusy(false);
  };
  return (
    <li className="flex flex-col gap-2 border-t border-hairline pt-3 first:border-t-0 first:pt-0">
      <p className="text-[15px] font-medium text-ink-muted">{label}</p>
      <p className="text-body break-words text-ink">{s.value}</p>
      {s.candidate && <p className="text-[15px] text-ink-soft">{t("lookup.candidate", { name: s.candidate })}</p>}
      <p className="text-[15px] text-ink-soft">
        {t("lookup.sources")}{" "}
        {s.sources.map((src, i) => (
          <span key={src.url}>
            {i > 0 && ", "}
            <a href={src.url} target="_blank" rel="noreferrer" className="underline">
              {src.publisher || src.title}
            </a>
          </span>
        ))}
      </p>
      <div aria-live="polite">
        {s.status === "pending" ? (
          <div className="flex flex-wrap gap-3">
            <Button className="min-h-11 px-5" disabled={busy} onClick={() => go(true)}>
              {t("lookup.yes")}
            </Button>
            <Button variant="secondary" className="min-h-11 px-5" disabled={busy} onClick={() => go(false)}>
              {t("lookup.no")}
            </Button>
          </div>
        ) : (
          <p className={s.status === "confirmed" ? "font-medium text-you-text" : "text-ink-muted"}>
            {t(s.status === "confirmed" ? "lookup.confirmed" : "lookup.rejected")}
          </p>
        )}
        {failed && <p className="text-ink-soft">{t("toast.saveFailed")}</p>}
      </div>
    </li>
  );
}

// ---------- Email + alert frequency ----------

type MagicLinkAnswer = { status: "sent" | "outbox" | "failed"; dev_link?: string };

export function EmailStep({ profileId, linkExpired }: { profileId?: string; linkExpired?: boolean }) {
  const { t } = useI18n();
  const titleId = useId();
  const hintId = useId();
  const [email, setEmail] = useState("");
  const [instant, setInstant] = useState(true);
  const [weekly, setWeekly] = useState(true);
  const [state, setState] = useState<"idle" | "busy" | "invalid" | "error" | MagicLinkAnswer>("idle");
  const [sentTo, setSentTo] = useState("");

  const submit = async () => {
    const value = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return setState("invalid");
    if (!profileId) return;
    setState("busy");
    const res = await sendJson<MagicLinkAnswer>("/v1/auth/magic-link", "POST", {
      profile_id: profileId,
      email: value,
      alert_instant: instant,
      alert_weekly: weekly,
    });
    setSentTo(value);
    setState(res.state === "ok" ? res.data : "error");
  };

  const answer = typeof state === "object" ? state : null;
  const message: MessageKey | null =
    state === "invalid" ? "email.invalid"
    : state === "error" || answer?.status === "failed" ? "email.failed"
    : answer?.status === "outbox" && !(import.meta.env.DEV && answer.dev_link) ? "email.outbox"
    : null;

  return (
    <section aria-labelledby={titleId} className="cs-rise flex flex-col gap-4 rounded-banner border border-hairline bg-card p-5">
      <h3 id={titleId} className="text-[20px] font-semibold text-ink">
        {t("email.title")}
      </h3>
      {linkExpired && <Notice>{t("onb.linkExpired")}</Notice>}
      <p id={hintId} className="text-[15px] leading-snug text-ink-soft">
        {profileId ? t("email.hint") : t("email.needsProfile")}
      </p>
      {profileId && (
        <form
          className="flex flex-col gap-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <Field label={t("email.label")}>
            {({ id }) => (
              <Input
                id={id}
                type="email"
                autoComplete="email"
                inputMode="email"
                value={email}
                aria-invalid={state === "invalid" || undefined}
                aria-describedby={hintId}
                onChange={(e) => setEmail(e.target.value)}
              />
            )}
          </Field>
          <Switch label={t("email.instant")} hint={t("email.instantHint")} checked={instant} onChange={setInstant} />
          <Switch label={t("email.weekly")} hint={t("email.weeklyHint")} checked={weekly} onChange={setWeekly} />
          <LoadingButton
            type="submit"
            state={state === "busy" ? "busy" : answer?.status === "sent" ? "done" : "idle"}
            idleLabel={t("email.submit")}
            busyLabel={t("email.sending")}
            doneLabel={t("email.sentLabel")}
            disabled={state === "busy"}
            className="self-start"
          />
        </form>
      )}
      <div aria-live="polite" className="flex flex-col gap-3">
        {message && <p className="text-body text-ink">{t(message)}</p>}
        {answer?.status === "sent" && <p className="text-body text-ink">{t("email.sent", { email: sentTo })}</p>}
        {/* Dev builds only: without an email provider the link stays in the outbox; the API returns it in development. */}
        {import.meta.env.DEV && answer?.status === "outbox" && answer.dev_link && (
          <div className="flex flex-col gap-2 rounded-field border border-dashed border-line p-4">
            <p className="font-semibold text-ink">{t("email.dev.title")}</p>
            <p className="text-[15px] leading-snug text-ink-soft">{t("email.dev.hint")}</p>
            <a
              href={devLinkHere(answer.dev_link)}
              className="cs-gel inline-flex min-h-11 items-center self-start rounded-full bg-ink px-5 font-medium text-card no-underline"
            >
              {t("email.dev.open")}
            </a>
          </div>
        )}
      </div>
    </section>
  );
}

/** The API builds the link from PUBLIC_WEB_URL; in dev keep it on this origin so the session cookie lands here. */
function devLinkHere(link: string): string {
  try {
    const u = new URL(link);
    return `${location.origin}${u.pathname}${u.search}`;
  } catch {
    return link;
  }
}
