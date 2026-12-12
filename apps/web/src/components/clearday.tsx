// Clear Day building blocks for Curbside (DESIGN.md 6). Each one names the board or reference it comes from.
// Presentational only: no data fetching here.
import { useId, type ElementType, type ReactNode } from "react";
import { ThinkingLoader } from "@/components/ui/thinking-loader";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

/** Glass surface over the real map. "dialog" = radius 38 + dialog shadow (BWarning); "card" = radius 28 (Handoff GlassCard). */
export function GlassPanel({
  as: Tag = "section",
  kind = "card",
  strong,
  className,
  children,
  ...rest
}: {
  as?: ElementType;
  kind?: "dialog" | "card";
  strong?: boolean;
  className?: string;
  children: ReactNode;
} & Record<string, unknown>) {
  return (
    <Tag {...rest} className={cx(kind === "dialog" ? "cs-glass-dialog" : strong ? "cs-glass-strong-card" : "cs-glass-card", className)}>
      {children}
    </Tag>
  );
}

/** Clear Day eyebrow: 15/600 caps, .12em, muted ink. */
export function Eyebrow({ as: Tag = "p", className, children, id }: { as?: ElementType; className?: string; children: ReactNode; id?: string }) {
  return (
    <Tag id={id} className={cx("cs-eyebrow", className)}>
      {children}
    </Tag>
  );
}

/** Cited Answer source chip (Clear Day): 44px pill, numbered navy disc, publisher's full name, arrow. Opens the source. */
export function SourceChip({
  n,
  href,
  children,
  title,
  onPoint,
}: {
  n: number;
  href: string;
  children: ReactNode;
  title?: string;
  /** Pointing at a source lights up the reason it backs (Clear Day). */
  onPoint?: (on: boolean) => void;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      title={title}
      onMouseEnter={() => onPoint?.(true)}
      onMouseLeave={() => onPoint?.(false)}
      onFocus={() => onPoint?.(true)}
      onBlur={() => onPoint?.(false)}
      className="cs-pill cs-gel max-w-full self-start py-1.5 pr-4 pl-1.5 leading-snug hover:bg-card"
    >
      <span className="cs-num" aria-hidden="true">
        {n}
      </span>
      <span className="min-w-0 break-words">{children}</span>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true" className="flex-none">
        <path d="M7 17 17 7M9 7h8v8" />
      </svg>
    </a>
  );
}

/** A quote from the owner's own words, cited under a profile value (affectUI Cited Answer pattern on a Clear Day chip). */
export function QuoteChip({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <span className="cs-pill inline-flex max-w-full items-start gap-2 self-start rounded-[18px] px-3 py-2 text-small leading-snug font-normal text-ink-soft">
      <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" className="mt-0.5 flex-none text-ink-muted" fill="currentColor">
        <path d="M9.5 6C6.5 6 4 8.6 4 11.8V18h6v-6H7c0-2 1.1-3.3 2.5-3.5V6zm10 0c-3 0-5.5 2.6-5.5 5.8V18h6v-6h-3c0-2 1.1-3.3 2.5-3.5V6z" />
      </svg>
      <span className="min-w-0 break-words">
        {label && <span className="sr-only">{label} </span>}
        {children}
      </span>
    </span>
  );
}

/** BCheckout fact tile: small label over the value. */
export function FactTile({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cx("cs-tile flex min-w-0 flex-col gap-0.5", className)}>
      <dt className="text-small text-ink-muted">{label}</dt>
      <dd className="min-w-0 text-body font-semibold break-words text-ink">{children}</dd>
    </div>
  );
}

/**
 * Clear Day status pill with the affectUI Thinking Loader: phases shimmer while working,
 * then a drawn check and a done line ("Read in 4s").
 */
export function StatusPill({
  phases,
  done,
  doneLabel,
  plain,
  className,
}: {
  phases: string[];
  done?: boolean;
  doneLabel?: string | ((s: number) => string);
  plain?: boolean;
  className?: string;
}) {
  return (
    <ThinkingLoader
      phases={phases}
      done={done}
      doneLabel={doneLabel}
      interval={2400}
      variant={plain ? "plain" : "pill"}
      className={cx("cs-loader", className)}
    />
  );
}

/**
 * Honest empty / unavailable / error state (BCheckout toolbar popup: title line, one plain sentence, actions).
 * `tone="you"` marks a good-news state with the teal check.
 */
export function StateCard({
  title,
  children,
  action,
  tone = "neutral",
  bare,
  className,
}: {
  title?: string;
  children?: ReactNode;
  action?: ReactNode;
  tone?: "neutral" | "you" | "quiet";
  /** No surface of its own: for a state that sits directly on a glass panel. */
  bare?: boolean;
  className?: string;
}) {
  return (
    <div
      role="status"
      className={cx(
        "cs-rise flex flex-col gap-2",
        bare ? "" : tone === "quiet" ? "rounded-banner bg-fill-subtle px-5 py-4" : "cs-tile rounded-banner !px-5 !py-4",
        className,
      )}
    >
      {title && (
        <p className="flex items-center gap-2.5 text-body font-semibold text-ink">
          {tone === "you" ? (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--cs-you)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path className="cs-draw" d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          ) : (
            <span aria-hidden="true" className="h-2.5 w-2.5 flex-none rounded-full bg-ink-muted/60" />
          )}
          {title}
        </p>
      )}
      {children && <div className="text-body leading-relaxed text-ink-soft">{children}</div>}
      {action && <div className="mt-1 flex flex-wrap gap-3">{action}</div>}
    </div>
  );
}

/** Clear Day choice buttons: always an equal pair, same size, color and weight, gel press. */
export function ChoicePair({
  first,
  second,
  disabled,
}: {
  first: { label: ReactNode; onClick: () => void };
  second: { label: ReactNode; onClick: () => void };
  disabled?: boolean;
}) {
  const cls =
    "cs-gel min-h-14 rounded-full bg-pill px-5 text-button font-medium text-ink shadow-raised hover:bg-card disabled:cursor-not-allowed disabled:opacity-60";
  return (
    <div className="grid grid-cols-2 gap-3">
      <button type="button" className={cls} onClick={first.onClick} disabled={disabled}>
        {first.label}
      </button>
      <button type="button" className={cls} onClick={second.onClick} disabled={disabled}>
        {second.label}
      </button>
    </div>
  );
}

/** Skeleton tiles while content is on its way (Clear Day skeleton shimmer). */
export function SkeletonRows({ rows = 2 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-3" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex gap-3">
          <span className="cs-skeleton h-10 w-10 flex-none rounded-full" />
          <span className="flex flex-1 flex-col gap-2 pt-1">
            <span className="cs-skeleton h-4 w-[85%] rounded-full" />
            <span className="cs-skeleton h-4 w-[55%] rounded-full" />
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * Mail client frame for the first-alert inbox preview (brief 7): sender row, subject, recipient and time,
 * then the email itself (children: the sandboxed iframe). No content is made up here: every line is passed in.
 */
export function MailFrame({
  from,
  subject,
  to,
  when,
  status,
  children,
}: {
  from: string;
  subject: string;
  to?: string;
  when?: string;
  status?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <article aria-labelledby={id} className="overflow-hidden rounded-[22px] bg-card shadow-card ring-1 ring-hairline">
      <header className="flex flex-col gap-3 border-b border-hairline px-5 pt-4 pb-4">
        <div className="flex items-start gap-3">
          <span aria-hidden="true" className="grid h-11 w-11 flex-none place-items-center rounded-full bg-ink text-[17px] font-semibold text-card">
            {from.trim().charAt(0).toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <p className="font-semibold text-ink">{from}</p>
              {when && <p className="text-small text-ink-muted">{when}</p>}
            </div>
            {to && <p className="text-small text-ink-muted">{to}</p>}
          </div>
        </div>
        <h3 id={id} className="text-[22px] leading-snug font-normal text-ink">
          {subject}
        </h3>
        {status}
      </header>
      <div className="bg-white">{children}</div>
    </article>
  );
}
