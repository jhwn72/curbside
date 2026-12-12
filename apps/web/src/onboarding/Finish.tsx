// The last steps of onboarding (brief 3.1): the "Is this you?" business lookup and the
// email + alert frequency step that sends the magic link.
// Logic lives in ./useFinish.ts; this file is markup only.
import { useId, useState } from "react";
import { useI18n } from "@/i18n";
import type { MessageKey } from "@/i18n/en";
import { Field, Input, LoadingButton, Notice, Switch } from "@/components/ui";
import { ChoicePair, Eyebrow, SourceChip, StateCard, StatusPill } from "@/components/clearday";
import type { PartialProfile } from "./extract";
import { devLinkHere, useLookup, useMagicLink, type Suggestion } from "./useFinish";

export type { Suggestion };

// ---------- "Is this you?" ----------

/** Runs POST /v1/onboard/lookup once, then shows each suggestion with its sources for the owner to confirm. */
export function Lookup({ profileId, onProfile }: { profileId: string; onProfile: (p: PartialProfile) => void }) {
  const { t } = useI18n();
  const titleId = useId();
  const { state, decide } = useLookup(profileId, onProfile);

  if (state === "loading") {
    return (
      <div role="status">
        <StatusPill phases={[t("lookup.searching")]} />
      </div>
    );
  }
  if (state === "failed") return <StateCard tone="quiet">{t("lookup.failed")}</StateCard>;
  if (state.status === "not_needed") return null;
  if (!state.suggestions.length) return <StateCard tone="quiet">{t("lookup.none")}</StateCard>;

  return (
    <section aria-labelledby={titleId} className="cs-rise cs-tile flex flex-col gap-4 !rounded-[28px] !p-6">
      <h3 id={titleId} className="text-title font-semibold text-ink">
        {t("lookup.title")}
      </h3>
      <p className="text-body leading-snug text-ink-soft">
        {t(state.status === "several_matches" ? "lookup.several" : "lookup.hint")}
      </p>
      <ul className="flex flex-col gap-5">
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
    <li className="flex flex-col gap-3 border-t border-hairline pt-5 first:border-t-0 first:pt-0">
      <div className="flex flex-col gap-1">
        <Eyebrow>{label}</Eyebrow>
        <p className="text-[22px] leading-snug font-normal break-words text-ink">{s.value}</p>
        {s.candidate && <p className="text-small text-ink-soft">{t("lookup.candidate", { name: s.candidate })}</p>}
      </div>
      <div className="flex flex-col gap-2">
        <p className="text-small text-ink-muted">{t("lookup.sources")}</p>
        <div className="flex flex-wrap gap-2">
          {s.sources.map((src, i) => (
            <SourceChip key={src.url} n={i + 1} href={src.url} title={src.title}>
              {src.publisher || src.title}
            </SourceChip>
          ))}
        </div>
      </div>
      <div aria-live="polite">
        {s.status === "pending" ? (
          <ChoicePair
            disabled={busy}
            first={{ label: t("lookup.yes"), onClick: () => void go(true) }}
            second={{ label: t("lookup.no"), onClick: () => void go(false) }}
          />
        ) : s.status === "confirmed" ? (
          <StateCard tone="you" title={t("lookup.confirmed")} />
        ) : (
          <p className="text-body text-ink-muted">{t("lookup.rejected")}</p>
        )}
        {failed && <p className="mt-2 text-body text-ink-soft">{t("toast.saveFailed")}</p>}
      </div>
    </li>
  );
}

// ---------- Email + alert frequency ----------

/** Why the owner is back here from a magic link: it expired or was used, or its address is on another profile. */
export type LinkIssue = "expired" | "in_use";

export function EmailStep({
  profileId,
  linkIssue,
  onShowMap,
}: {
  profileId?: string;
  linkIssue?: LinkIssue;
  /** Go to the map without confirming email (alerts stay off until they do). */
  onShowMap?: () => void;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const hintId = useId();
  const [email, setEmail] = useState("");
  const [instant, setInstant] = useState(true);
  const [weekly, setWeekly] = useState(true);
  const { state, sentTo, request } = useMagicLink(profileId);
  const submit = () => request(email, { instant, weekly });

  const answer = typeof state === "object" ? state : null;
  // Clear Day "Landing action": one ink-filled primary, the secondary is an underlined ink link beside it.
  // Before the email is sent it is "Skip for now"; after, it is simply the way to the map.
  const toMap = onShowMap && (
    <button
      type="button"
      onClick={onShowMap}
      className="cs-focus-glow inline-flex min-h-11 items-center gap-2 rounded-full px-1 text-button font-medium text-ink underline decoration-1 underline-offset-4 hover:decoration-2"
    >
      {t(answer?.status === "sent" ? "card.toMap" : "onb.skipToMap")}
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 12h14M13 6l6 6-6 6" />
      </svg>
    </button>
  );
  const message: MessageKey | null =
    state === "invalid" ? "email.invalid"
    : state === "error" || answer?.status === "failed" ? "email.failed"
    : answer?.status === "outbox" && !(import.meta.env.DEV && answer.dev_link) ? "email.outbox"
    : null;

  return (
    <section aria-labelledby={titleId} className="cs-rise cs-tile flex flex-col gap-4 !rounded-[28px] !p-6">
      <h3 id={titleId} className="text-title font-semibold text-ink">
        {t("email.title")}
      </h3>
      {linkIssue && <Notice>{t(linkIssue === "in_use" ? "onb.emailInUse" : "onb.linkExpired")}</Notice>}
      <p id={hintId} className="text-body leading-snug text-ink-soft">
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
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <LoadingButton
            type="submit"
            state={state === "busy" ? "busy" : answer?.status === "sent" ? "done" : "idle"}
            idleLabel={t("email.submit")}
            busyLabel={t("email.sending")}
            doneLabel={t("email.sentLabel")}
            disabled={state === "busy"}
          />
          {toMap}
          </div>
        </form>
      )}
      {!profileId && toMap && <div className="self-start">{toMap}</div>}
      <div aria-live="polite" className="flex flex-col gap-3">
        {message && <p className="text-body text-ink">{t(message)}</p>}
        {answer?.status === "sent" && <StateCard tone="you" title={t("email.sentLabel")}>{t("email.sent", { email: sentTo })}</StateCard>}
        {/* Dev builds only: without an email provider the link stays in the outbox; the API returns it in development. */}
        {import.meta.env.DEV && answer?.status === "outbox" && answer.dev_link && (
          <div className="flex flex-col gap-2 rounded-sheet border border-dashed border-line p-4">
            <p className="font-semibold text-ink">{t("email.dev.title")}</p>
            <p className="text-small leading-snug text-ink-soft">{t("email.dev.hint")}</p>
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

