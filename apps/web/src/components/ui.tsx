// Curbside base components. All values come from design tokens (theme.css utilities).
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ComponentProps,
  type ReactNode,
} from "react";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

// ---------- Button ----------
type ButtonVariant = "primary" | "secondary" | "quiet";
const BUTTON: Record<ButtonVariant, string> = {
  // Primary: ink fill, card-colored text (Scout primary action)
  primary: "bg-ink text-card shadow-raised hover:bg-ink/90 disabled:bg-ink-muted",
  // Secondary: card with hairline, ink text
  secondary: "bg-card text-ink border border-line shadow-raised hover:bg-white",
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
  "w-full rounded-field border border-line bg-card px-4 text-body text-ink placeholder:text-ink-muted shadow-[inset_0_1px_2px_rgba(20,35,60,.06)] focus-visible:border-ink";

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
    <span className={cx("inline-flex min-h-9 items-center rounded-full px-3.5 text-chip font-medium", CHIP[tone], className)}>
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
    <Tag {...rest} className={cx("rounded-card bg-card p-6 shadow-card sm:p-8", className)}>
      {children}
    </Tag>
  );
}

// ---------- Switch ----------
/** On/off switch. Knob lands with the gel spring (designbookmark.com/motion/toggle-switch, simplified). */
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
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <label htmlFor={id} className="block text-body font-medium text-ink">
          {label}
        </label>
        {hint && (
          <p id={`${id}-hint`} className="text-[15px] leading-snug text-ink-muted">
            {hint}
          </p>
        )}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-describedby={hint ? `${id}-hint` : undefined}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cx(
          "relative h-[34px] w-[58px] flex-none rounded-full border transition-colors duration-200 disabled:opacity-50",
          checked ? "border-you bg-you" : "border-line bg-fill-subtle",
        )}
      >
        <span
          aria-hidden="true"
          className="absolute top-[3px] left-[3px] h-[26px] w-[26px] rounded-full bg-white shadow-raised transition-transform duration-[360ms] ease-gel motion-reduce:transition-none"
          style={{ transform: checked ? "translateX(24px)" : "translateX(0)" }}
        />
      </button>
    </div>
  );
}

// ---------- Segmented control ----------
/**
 * Two-to-four option switch whose highlight slides under the chosen option
 * (designbookmark.com/motion/segmented-control, without the squash).
 * Implemented as a radio group so arrow keys work.
 */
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
  const idx = Math.max(0, options.findIndex((o) => o.value === value));
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: React.KeyboardEvent) => {
    const d = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const next = (idx + d + options.length) % options.length;
    onChange(options[next].value);
    refs.current[next]?.focus();
  };
  return (
    <div role="radiogroup" aria-label={label} onKeyDown={onKey} className="relative inline-flex rounded-[18px] bg-fill-subtle p-1">
      <span
        aria-hidden="true"
        className="absolute top-1 bottom-1 left-1 rounded-[14px] bg-ink shadow-raised transition-transform duration-[420ms] ease-spring motion-reduce:transition-none"
        style={{ width: `calc((100% - 8px) / ${options.length})`, transform: `translateX(${idx * 100}%)` }}
      />
      {options.map((o, i) => (
        <button
          key={o.value}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={i === idx}
          tabIndex={i === idx ? 0 : -1}
          onClick={() => onChange(o.value)}
          className={cx(
            "relative z-10 min-h-[var(--cs-tap)] min-w-24 flex-1 rounded-[14px] px-5 text-chip font-medium transition-colors duration-200",
            i === idx ? "text-card" : "text-ink-soft",
          )}
        >
          {o.label}
        </button>
      ))}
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
        "cs-rise rounded-banner px-5 py-4 text-body",
        tone === "you" ? "bg-you-tint text-you-text" : "bg-fill-subtle text-ink-soft",
      )}
    >
      {children}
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
