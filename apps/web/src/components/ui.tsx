// Curbside base components, restyled to Clear Day v1.0 (DESIGN.md 6). All values come from design tokens.
// Switch and Segmented are Liquid Glass controls (Switch, GlassTabs) behind the same props as before.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useState,
  type ButtonHTMLAttributes,
  type ComponentProps,
  type ReactNode,
} from "react";
import { Switch as GlassSwitch } from "@/components/liquid-glass/controls/Switch";
import { GlassTabs } from "@/components/liquid-glass";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

// ---------- Button ----------
type ButtonVariant = "primary" | "secondary" | "quiet";
const BUTTON: Record<ButtonVariant, string> = {
  // Primary: ink fill, card-colored text (Clear Day primary action)
  primary: "bg-ink text-card shadow-[0_10px_24px_rgba(20,35,60,.22)] hover:bg-ink/92 disabled:bg-ink-muted",
  // Secondary: Clear Day choice button, white glass pill with a raised shadow
  secondary: "bg-pill text-ink shadow-raised hover:bg-card",
  // Quiet: text-like, still a full tap target
  quiet: "bg-transparent text-ink underline underline-offset-4 hover:bg-fill-subtle",
};

export function Button({
  variant = "primary",
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return (
    <button
      type="button"
      {...props}
      className={cx(
        "cs-gel inline-flex min-h-[var(--cs-button-h)] items-center justify-center gap-2 rounded-full px-6 text-button font-medium",
        "disabled:cursor-not-allowed disabled:opacity-60",
        BUTTON[variant],
        className,
      )}
    />
  );
}

/**
 * Submit button with the "Loading to success" pattern (designbookmark.com/motion/loading-success):
 * label drops away, a spinner turns while working, then a check draws itself.
 */
export function LoadingButton({
  state,
  idleLabel,
  busyLabel,
  doneLabel,
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  state: "idle" | "busy" | "done";
  idleLabel: string;
  busyLabel: string;
  doneLabel: string;
}) {
  return (
    <Button
      {...props}
      aria-busy={state === "busy"}
      className={cx("min-w-[220px]", state === "done" && "bg-you hover:bg-you", className)}
    >
      {state === "idle" && <span className="cs-fade">{idleLabel}</span>}
      {state === "busy" && (
        <span className="cs-fade inline-flex items-center gap-3">
          <span className="cs-spinner" aria-hidden="true" />
          <span>{busyLabel}</span>
        </span>
      )}
      {state === "done" && (
        <span className="cs-rise inline-flex items-center gap-2 text-white">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
            <path className="cs-draw" d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
          {doneLabel}
        </span>
      )}
    </Button>
  );
}

// ---------- Fields ----------
const FIELD =
  "w-full rounded-field border border-line bg-field px-4 text-body text-ink placeholder:text-ink-muted shadow-[inset_0_1px_2px_rgba(20,35,60,.06)] transition-colors duration-300 ease-calm focus-visible:border-ink focus-visible:bg-card";

export function Label({ htmlFor, children, className }: { htmlFor: string; children: ReactNode; className?: string }) {
  return (
    <label htmlFor={htmlFor} className={cx("block text-chip font-medium text-ink-soft", className)}>
      {children}
    </label>
  );
}

export function TextArea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea {...props} className={cx(FIELD, "py-4 leading-relaxed", className)} />;
}

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input {...props} className={cx(FIELD, "min-h-[var(--cs-tap)] py-2", className)} />;
}

export function Select({ className, children, ...props }: ComponentProps<"select">) {
  return (
    <select {...props} className={cx(FIELD, "min-h-[var(--cs-tap)] appearance-auto py-2 pr-8", className)}>
      {children}
    </select>
  );
}

/** Label + control stacked, with an optional hint wired up via aria-describedby. */
export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: (ids: { id: string; describedBy?: string }) => ReactNode;
}) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children({ id, describedBy: hintId })}
      {hint && (
        <p id={hintId} className="text-[15px] leading-snug text-ink-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

// ---------- Chip ----------
type ChipTone = "neutral" | "recent" | "you";
const CHIP: Record<ChipTone, string> = {
  neutral: "bg-fill-subtle text-ink",
  recent: "bg-recent-tint text-recent-text",
  you: "bg-you-tint text-you-text",
};
export function Chip({ tone = "neutral", children, className }: { tone?: ChipTone; children: ReactNode; className?: string }) {
  return (
    <span className={cx("inline-flex min-h-9 items-center rounded-full px-4 text-chip font-medium", CHIP[tone], className)}>
      {children}
    </span>
  );
}

// ---------- Card ----------
export function Card({
  as: Tag = "section",
  className,
  children,
  ...rest
}: { as?: "section" | "div" | "article" | "aside"; className?: string; children: ReactNode } & Record<string, unknown>) {
  return (
    <Tag {...rest} className={cx("cs-glass-card p-6 sm:p-8", className)}>
      {children}
    </Tag>
  );
}

// ---------- Switch ----------
/** On/off switch: Liquid Glass Switch ("Flip"), teal track (the "you" accent), Clear Day label sizes. */
export function Switch({
  checked,
  onChange,
  label,
  hint,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
  disabled?: boolean;
}) {
  return (
    <div className="cs-switch">
      <GlassSwitch label={label} description={hint} checked={checked} onChange={onChange} disabled={disabled} color="#0F766E" size="lg" labelSide="left" />
    </div>
  );
}

// ---------- Segmented control ----------
/** Two-to-four option switch: Liquid Glass GlassTabs, its lens travels to the choice (designbookmark Segmented control). */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="cs-tabs">
      <GlassTabs
        aria-label={label}
        size="lg"
        value={value}
        onValueChange={(v) => v != null && onChange(v as T)}
        options={options}
        highlightClassName="bg-card shadow-raised"
      />
    </div>
  );
}

// ---------- Toast ----------
type ToastItem = { id: number; text: string };
const ToastCtx = createContext<(text: string) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children, closeLabel }: { children: ReactNode; closeLabel: string }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const show = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setItems((xs) => [...xs, { id, text }]);
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), 6000);
  }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      <div aria-live="polite" role="status" className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col items-center gap-3 sm:bottom-6">
        {items.map((t) => (
          <div
            key={t.id}
            className="cs-glass cs-pop pointer-events-auto flex max-w-lg items-center gap-3 rounded-toast py-3 pr-2 pl-5 text-body text-ink shadow-toast"
          >
            <span>{t.text}</span>
            <button
              type="button"
              aria-label={closeLabel}
              onClick={() => setItems((xs) => xs.filter((x) => x.id !== t.id))}
              className="grid h-11 w-11 flex-none place-items-center rounded-full text-[22px] text-ink-soft hover:bg-fill-subtle"
            >
              <span aria-hidden="true">×</span>
            </button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

// ---------- Notice (honest status line) ----------
export function Notice({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "you" }) {
  return (
    <div
      role="status"
      className={cx(
        "cs-rise flex items-start gap-3 rounded-banner px-5 py-4 text-body leading-relaxed",
        tone === "you" ? "bg-you-tint text-you-text" : "cs-tile text-ink-soft",
      )}
    >
      <span aria-hidden="true" className={cx("mt-2.5 h-2 w-2 flex-none rounded-full", tone === "you" ? "bg-you" : "bg-ink-muted/60")} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/** Tracks prefers-reduced-motion for JS-driven motion (map fly-to). */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    const on = () => setReduced(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return reduced;
}
