// One real source as a floating glass document. Its kind decides the face: a court docket shows
// the case number, court and filing date (from the record the docket backs); a filing shows its
// title; a news story shows outlet, language and headline; a rule page its title and publisher.
// It is a plain link to the source's own URL.
import type { LawsuitRecord } from "@curbside/shared";
import { formatDate } from "@/i18n";
import { isRecent } from "@/dashboard/lawsuits";
import type { Doc } from "./compose";

const KIND_LABEL = { docket: "Court docket", filing: "Court filing", news: "News", rule: "Rule text" } as const;
const LANGUAGE = { en: "English", es: "Español", ko: "한국어", vi: "Tiếng Việt", zh: "中文" } as Record<string, string>;
const TILTS = ["-1.2deg", "0.9deg", "-0.6deg", "1.3deg"];
const SHIFTS = ["0px", "22px", "-8px", "14px"];

const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

export function DocCard({
  doc,
  record,
  index,
  active,
  onPoint,
}: {
  doc: Doc;
  record: LawsuitRecord;
  index: number;
  active: boolean;
  onPoint: (on: boolean) => void;
}) {
  const { source: s, kind } = doc;
  const filed = formatDate(record.filed_date, "en");
  const lang = doc.language ? LANGUAGE[doc.language] : undefined;
  return (
    <a
      href={s.url}
      target="_blank"
      rel="noreferrer"
      data-doc={doc.n}
      className={"st-doc " + (active ? "is-active" : "")}
      style={{ ["--tilt" as string]: TILTS[index % 4], ["--shift" as string]: SHIFTS[index % 4], animationDelay: "120ms" }}
      onPointerEnter={(e) => e.pointerType === "mouse" && onPoint(true)}
      onPointerLeave={(e) => e.pointerType === "mouse" && onPoint(false)}
      onFocus={() => onPoint(true)}
      onBlur={() => onPoint(false)}
    >
      {/* The accessible name is the visible text (WCAG 2.5.3), plus these hidden words. */}
      <span className="sr-only">Source </span>
      <span className="flex items-center gap-2 pr-6 text-small text-ink-muted">
        <span className="cs-num">{doc.n}</span>
        <span className="font-semibold tracking-wide uppercase">{KIND_LABEL[kind]}</span>
        {lang && <span>· {lang}</span>}
      </span>

      {kind === "docket" ? (
        <>
          {record.case_number && <span className="st-doc-mono text-[22px] leading-tight font-semibold text-ink">{record.case_number}</span>}
          <span className="text-small leading-snug text-ink-soft">{record.court ?? s.publisher}</span>
          {filed && (
            <span className="text-small text-ink-soft">
              Filed <b className={"font-semibold " + (isRecent(record) ? "text-recent-text" : "text-ink")}>{filed}</b>
            </span>
          )}
        </>
      ) : (
        <>
          <span className="line-clamp-3 text-body leading-snug font-semibold text-ink">{s.title}</span>
          {s.published_at && <span className="text-small text-ink-soft">{formatDate(s.published_at, "en")}</span>}
        </>
      )}

      <span className="st-doc-lines mt-1" aria-hidden="true">
        <span style={{ width: "92%" }} />
        <span style={{ width: "78%" }} />
        <span style={{ width: "54%" }} />
      </span>
      <span className="mt-1 flex items-center gap-1.5 text-small font-medium text-ink-soft">
        {s.publisher} · {host(s.url)}
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true" className="flex-none">
          <path d="M7 17 17 7M9 7h8v8" />
        </svg>
      </span>
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}
