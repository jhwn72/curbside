import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { BusinessType } from "@curbside/shared";
import { LOCALES, useI18n } from "@/i18n";
import type { MessageKey } from "@/i18n/en";
import { Button, Input, Select } from "@/components/ui";
import { Eyebrow, GlassPanel, QuoteChip, StatusPill } from "@/components/clearday";
import type { PartialProfile } from "./extract";
import { BUSINESS_TYPES, FIELDS, GROUPS, isHidden, quoteFor, readPath, type FieldDef } from "./fields";

type Phase = "empty" | "streaming" | "final";

/** The voice-to-profile hero: which tiles have landed, and the hooks for flights and threads. Absent = show everything. */
export type Reveal = {
  shown: Set<string>;
  landing: Set<string>;
  idle: boolean;
  register: (path: string, el: HTMLElement | null) => void;
  active: string | null;
  onActive: (path: string | null) => void;
};

export function ProfileCard({
  profile,
  phase,
  edited,
  onEdit,
  footer,
  reveal,
  status,
}: {
  profile: PartialProfile;
  phase: Phase;
  edited: Set<string>;
  onEdit: (path: string, value: unknown) => void;
  footer?: ReactNode;
  reveal?: Reveal;
  /** Replaces the default status pill (the honest reading steps). */
  status?: ReactNode;
}) {
  const { t } = useI18n();
  const titleId = useId();

  // Stagger fields that arrive in the same chunk: each new one gets the next --i (Streaming reply).
  const seen = useRef(new Set<string>());
  const order = useRef(new Map<string, number>());
  const fresh: string[] = [];
  for (const f of FIELDS) {
    const present = phase === "final" || readPath(profile, f.path) !== undefined;
    if (present && !seen.current.has(f.path)) fresh.push(f.path);
  }
  fresh.forEach((p, i) => order.current.set(p, i));
  useEffect(() => {
    fresh.forEach((p) => seen.current.add(p));
  });

  const arrived = (f: FieldDef) => (phase === "final" || readPath(profile, f.path) !== undefined) && !isHidden(profile, f.path);
  const known = (f: FieldDef) => arrived(f) && !isUnknown(readPath(profile, f.path)) && (!reveal || reveal.shown.has(f.path));
  // Unknowns gather once every found field has landed, so they never jump ahead of the hero.
  const unsure = !reveal || (phase === "final" && reveal.idle) ? FIELDS.filter((f) => arrived(f) && isUnknown(readPath(profile, f.path))) : [];
  const anyKnown = FIELDS.some(known);
  // The "Read in Ns" pill only tells the truth after a read this visit, not for a profile restored from the server.
  const read = useRef(false);
  if (phase === "streaming") read.current = true;

  return (
    <GlassPanel as="section" aria-labelledby={titleId} className="flex flex-col gap-6 p-6 sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={titleId} className="text-title-lg leading-tight font-normal text-ink">
          {t("card.title")}
        </h2>
        {status ??
          ((phase === "streaming" || (phase === "final" && read.current)) && (
          <StatusPill
            phases={[t("card.thinking"), t("card.filling")]}
            done={phase === "final"}
            doneLabel={(sec) => t("card.readIn", { s: String(sec) })}
          />
        ))}
      </div>

      {phase === "empty" && !anyKnown && <EmptyProfile />}
      {phase === "streaming" && !anyKnown && (
        <div className="grid gap-2 sm:grid-cols-2" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="cs-tile flex flex-col gap-2.5 py-4">
              <span className="cs-skeleton h-3.5 w-1/3 rounded-full" />
              <span className="cs-skeleton h-5 w-2/3 rounded-full" />
            </div>
          ))}
        </div>
      )}

      {GROUPS.map((g) => {
        const rows = FIELDS.filter((f) => f.group === g && known(f));
        if (!rows.length) return null;
        return (
          <div key={g} className="flex flex-col gap-2.5">
            <Eyebrow as="h3" className="cs-fade">
              {t(g)}
            </Eyebrow>
            <ul className="grid gap-2 sm:grid-cols-2">
              {rows.map((f) => (
                <FieldRow
                  key={f.path}
                  def={f}
                  value={readPath(profile, f.path)}
                  detail={f.path === "business_type" ? profile.business_type_detail : undefined}
                  quote={quoteFor(profile, f.path)}
                  edited={edited.has(f.path)}
                  index={order.current.get(f.path) ?? 0}
                  onSave={(v) => onEdit(f.path, v)}
                  reveal={reveal}
                />
              ))}
            </ul>
          </div>
        );
      })}

      {unsure.length > 0 && <NotSureGroup fields={unsure} profile={profile} onEdit={onEdit} />}

      {footer}
    </GlassPanel>
  );
}

/** A quote that only repeats the value ("Westminster" → Westminster) adds nothing, so it isn't shown. */
const norm = (x: string) => x.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const sameWords = (quote: string, shown: string) => {
  const q = norm(quote);
  return q === norm(shown) || norm(shown).includes(q);
};
const isUnknown = (v: unknown) => v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);
const WIDE = new Set(["name", "business_type", "address", "online.website_url", "languages", "facility.entrance.door_type"]);

/** Before anything is written: the four groups the card will fill, as quiet ghost tiles, and one honest line. */
function EmptyProfile() {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-5">
      <p className="text-body text-ink-soft">{t("card.empty")}</p>
      <div className="grid gap-x-2 gap-y-4 sm:grid-cols-2" aria-hidden="true">
        {GROUPS.map((g) => (
          <div key={g} className="flex flex-col gap-2">
            <span className="cs-eyebrow opacity-70">{t(g)}</span>
            <span className="h-14 rounded-sheet border border-dashed border-ink/15" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Unknown fields in one compact group (Clear Day BPage banner: collapsed, it shows the count). Tap one to fill it in. */
function NotSureGroup({ fields, profile, onEdit }: { fields: FieldDef[]; profile: PartialProfile; onEdit: (path: string, value: unknown) => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<FieldDef | null>(null);
  const panelId = useId();
  const chips = useRef(new Map<string, HTMLButtonElement | null>());
  return (
    <div className="cs-rise rounded-banner bg-fill-subtle">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-14 w-full items-center gap-3 rounded-banner px-5 text-left"
      >
        <span className="flex-1 text-body text-ink">
          <span className="font-semibold">{t("card.notSureGroup")}</span>
          <span className="text-ink-soft"> · {t("card.notSureCount", { n: String(fields.length) })}</span>
        </span>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className={"flex-none text-ink-soft transition-transform duration-300 ease-spring " + (open ? "rotate-180" : "")}>
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div id={panelId} className="cs-rise flex flex-col gap-4 px-5 pb-5">
          <p className="text-small text-ink-muted">{t("card.notSureHint")}</p>
          <ul className="flex flex-wrap gap-2">
            {fields.map((f) => (
              <li key={f.path}>
                <button
                  ref={(el) => {
                    chips.current.set(f.path, el);
                  }}
                  type="button"
                  aria-pressed={editing?.path === f.path}
                  onClick={() => setEditing(editing?.path === f.path ? null : f)}
                  className={
                    "cs-gel inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-chip font-medium shadow-chip " +
                    (editing?.path === f.path ? "bg-ink text-card" : "bg-pill text-ink hover:bg-card")
                  }
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                  {t(f.label)}
                </button>
              </li>
            ))}
          </ul>
          {editing && (
            <div className="cs-tile">
              <p className="text-small text-ink-muted">{t(editing.label)}</p>
              <Editor
                key={editing.path}
                def={editing}
                label={t(editing.label)}
                value={readPath(profile, editing.path)}
                onCancel={() => {
                  const p = editing.path;
                  setEditing(null);
                  requestAnimationFrame(() => chips.current.get(p)?.focus());
                }}
                onSave={(v) => {
                  onEdit(editing.path, v);
                  setEditing(null);
                }}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function FieldRow({
  def,
  value,
  detail,
  quote,
  edited,
  index,
  onSave,
  reveal,
}: {
  def: FieldDef;
  value: unknown;
  detail?: string;
  quote?: string;
  edited: boolean;
  index: number;
  onSave: (v: unknown) => void;
  reveal?: Reveal;
}) {
  const { t, locale } = useI18n();
  const [editing, setEditing] = useState(false);
  const editBtn = useRef<HTMLButtonElement>(null);
  const label = t(def.label);

  const close = () => {
    setEditing(false);
    requestAnimationFrame(() => editBtn.current?.focus());
  };

  return (
    <li
      ref={(el) => reveal?.register(def.path, el)}
      data-path={def.path}
      onMouseEnter={quote ? () => reveal?.onActive(def.path) : undefined}
      onMouseLeave={quote ? () => reveal?.onActive(null) : undefined}
      onFocus={quote ? () => reveal?.onActive(def.path) : undefined}
      onBlur={quote ? () => reveal?.onActive(null) : undefined}
      className={
        "cs-tile relative flex min-w-0 flex-col gap-2 py-3.5 pr-14 transition-shadow duration-300 " +
        (!reveal ? "cs-field-in " : reveal.landing.has(def.path) ? "invisible " : "cs-land ") +
        (reveal?.active === def.path ? "cs-tile-on " : "") +
        (WIDE.has(def.path) || editing ? "sm:col-span-2" : "")
      }
      style={{ ["--i" as string]: index }}
    >
      <p className="text-small text-ink-muted">{label}</p>
      <p className="text-lede leading-snug font-medium break-words text-ink">
        {display(def, value, detail, t, locale)}
        {edited && <span className="ml-2 inline-flex rounded-full bg-you-tint px-2.5 py-0.5 align-middle text-small font-medium text-you-text">{t("card.edited")}</span>}
      </p>
      {quote && !editing && !sameWords(quote, display(def, value, detail, t, locale)) && (
        <QuoteChip label={t("card.fromLabel")}>“{quote}”</QuoteChip>
      )}
      {!editing && (
        <button
          ref={editBtn}
          type="button"
          onClick={() => setEditing(true)}
          aria-label={t("card.edit", { field: label })}
          className="cs-gel absolute top-2 right-2 grid h-11 w-11 place-items-center rounded-full text-ink-soft hover:bg-card hover:text-ink"
        >
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 20h4L19 9l-4-4L4 16v4z" />
            <path d="M13.5 6.5l4 4" />
          </svg>
        </button>
      )}
      {editing && (
        <Editor
          def={def}
          label={label}
          value={value}
          onCancel={close}
          onSave={(v) => {
            onSave(v);
            close();
          }}
        />
      )}
    </li>
  );
}

/** A field's value as the card shows it (also read out as each field lands). */
export function fieldText(def: FieldDef, p: PartialProfile, t: (k: MessageKey) => string, locale: string): string {
  return display(def, readPath(p, def.path), def.path === "business_type" ? p.business_type_detail : undefined, t, locale);
}

function display(
  def: FieldDef,
  value: unknown,
  detail: string | undefined,
  t: (k: MessageKey) => string,
  locale: string,
): string {
  switch (def.kind) {
    case "bool":
      return value ? t("card.yes") : t("card.no");
    case "type": {
      const base = t(`bt.${value as BusinessType}` as MessageKey);
      return detail ? `${base} · ${detail}` : base;
    }
    case "langs":
      return (value as string[]).map((l) => langName(l, locale)).join(", ");
    case "lang":
      return langName(value as string, locale);
    case "number":
      return new Intl.NumberFormat(locale).format(value as number);
    default:
      return String(value);
  }
}

function langName(tag: string, locale: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: "language" }).of(tag) ?? tag;
  } catch {
    return tag;
  }
}

function Editor({
  def,
  label,
  value,
  onSave,
  onCancel,
}: {
  def: FieldDef;
  label: string;
  value: unknown;
  onSave: (v: unknown) => void;
  onCancel: () => void;
}) {
  const { t, locale } = useI18n();
  const id = useId();
  const initial =
    value === null || value === undefined
      ? ""
      : def.kind === "bool"
        ? value
          ? "yes"
          : "no"
        : def.kind === "langs"
          ? (value as string[]).join(", ")
          : String(value);
  const [draft, setDraft] = useState(initial);
  const first = useRef<HTMLInputElement & HTMLSelectElement>(null);
  useEffect(() => first.current?.focus(), []);

  const parse = (): unknown => {
    const s = draft.trim();
    if (s === "") return null;
    switch (def.kind) {
      case "bool":
        return s === "yes";
      case "number": {
        const n = Number(s);
        return Number.isFinite(n) ? n : null;
      }
      case "langs":
        return s.split(",").map((x) => x.trim()).filter(Boolean);
      default:
        return s;
    }
  };

  return (
    <form
      className="cs-rise mt-1 flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(parse());
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") onCancel();
      }}
    >
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      {def.kind === "bool" ? (
        <Select id={id} ref={first} value={draft} onChange={(e) => setDraft(e.target.value)}>
          <option value="">{t("card.notSure")}</option>
          <option value="yes">{t("card.yes")}</option>
          <option value="no">{t("card.no")}</option>
        </Select>
      ) : def.kind === "type" ? (
        <Select id={id} ref={first} value={draft} onChange={(e) => setDraft(e.target.value)}>
          <option value="">{t("card.notSure")}</option>
          {BUSINESS_TYPES.map((bt) => (
            <option key={bt} value={bt}>
              {t(`bt.${bt}` as MessageKey)}
            </option>
          ))}
        </Select>
      ) : def.kind === "lang" ? (
        <Select id={id} ref={first} value={draft} onChange={(e) => setDraft(e.target.value)}>
          <option value="">{t("card.notSure")}</option>
          {LOCALES.map((l) => (
            <option key={l.code} value={l.code}>
              {l.label}
            </option>
          ))}
        </Select>
      ) : (
        <Input
          id={id}
          ref={first}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          inputMode={def.kind === "number" ? "numeric" : def.kind === "url" ? "url" : undefined}
          type={def.kind === "url" ? "url" : "text"}
          lang={locale}
        />
      )}
      <div className="flex gap-3">
        <Button type="submit" className="min-h-11 px-5">
          {t("card.save")}
        </Button>
        <Button variant="secondary" onClick={onCancel} className="min-h-11 px-5">
          {t("card.cancel")}
        </Button>
      </div>
    </form>
  );
}
