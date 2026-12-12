import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { BusinessType } from "@curbside/shared";
import { LOCALES, useI18n } from "@/i18n";
import type { MessageKey } from "@/i18n/en";
import { Button, Card, Input, Select } from "@/components/ui";
import type { PartialProfile } from "./extract";
import { BUSINESS_TYPES, FIELDS, GROUPS, isHidden, quoteFor, readPath, type FieldDef } from "./fields";

type Phase = "empty" | "streaming" | "final";

export function ProfileCard({
  profile,
  phase,
  edited,
  onEdit,
  footer,
}: {
  profile: PartialProfile;
  phase: Phase;
  edited: Set<string>;
  onEdit: (path: string, value: unknown) => void;
  footer?: ReactNode;
}) {
  const { t } = useI18n();
  const titleId = useId();

  // Stagger fields that arrive in the same chunk: each new one gets the next --i.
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

  const visible = (f: FieldDef) =>
    (phase === "final" || readPath(profile, f.path) !== undefined) && !isHidden(profile, f.path);

  const anyVisible = FIELDS.some(visible);

  return (
    <Card as="section" aria-labelledby={titleId} className="cs-glass flex flex-col gap-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={titleId} className="text-title font-normal text-ink">
          {t("card.title")}
        </h2>
        {phase === "streaming" && (
          <span className="cs-thinking text-chip font-medium" role="status">
            {t("card.thinking")}
          </span>
        )}
      </div>

      {!anyVisible && phase !== "streaming" && <p className="text-body text-ink-muted">{t("card.empty")}</p>}
      {!anyVisible && phase === "streaming" && (
        <div className="flex flex-col gap-3" aria-hidden="true">
          <div className="cs-skeleton h-6 w-2/3 rounded-full" />
          <div className="cs-skeleton h-6 w-1/2 rounded-full" />
        </div>
      )}

      {GROUPS.map((g) => {
        const rows = FIELDS.filter((f) => f.group === g && visible(f));
        if (!rows.length) return null;
        return (
          <div key={g} className="flex flex-col gap-1">
            <h3 className="cs-eyebrow cs-fade">{t(g)}</h3>
            <dl className="flex flex-col divide-y divide-hairline">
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
                />
              ))}
            </dl>
          </div>
        );
      })}

      {footer}
    </Card>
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
}: {
  def: FieldDef;
  value: unknown;
  detail?: string;
  quote?: string;
  edited: boolean;
  index: number;
  onSave: (v: unknown) => void;
}) {
  const { t, locale } = useI18n();
  const [editing, setEditing] = useState(false);
  const editBtn = useRef<HTMLButtonElement>(null);
  const quoteId = useId();
  const label = t(def.label);
  const unknown = value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);

  const close = () => {
    setEditing(false);
    requestAnimationFrame(() => editBtn.current?.focus());
  };

  return (
    <div className="group cs-field-in py-3" style={{ ["--i" as string]: index }}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <dt className="text-[15px] font-medium text-ink-muted">{label}</dt>
          <dd className={unknown ? "text-body text-ink-muted italic" : "text-body break-words text-ink"}>
            {unknown ? t("card.notSure") : display(def, value, detail, t, locale)}
            {edited && <span className="ml-2 rounded-full bg-you-tint px-2 py-0.5 text-[15px] font-medium text-you-text not-italic">{t("card.edited")}</span>}
          </dd>
          {quote && (
            <p
              id={quoteId}
              className={
                editing
                  ? "mt-1 text-[15px] leading-snug text-ink-soft"
                  : "mt-1 hidden text-[15px] leading-snug text-ink-soft group-focus-within:block group-hover:block"
              }
            >
              {t("card.from", { quote })}
            </p>
          )}
        </div>
        {!editing && (
          <button
            ref={editBtn}
            type="button"
            onClick={() => setEditing(true)}
            aria-label={t("card.edit", { field: label })}
            aria-describedby={quote ? quoteId : undefined}
            className="cs-gel grid h-11 w-11 flex-none place-items-center rounded-full text-ink-soft hover:bg-fill-subtle hover:text-ink"
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 20h4L19 9l-4-4L4 16v4z" />
              <path d="M13.5 6.5l4 4" />
            </svg>
          </button>
        )}
      </div>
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
    </div>
  );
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
      className="cs-rise mt-3 flex flex-col gap-3"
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
