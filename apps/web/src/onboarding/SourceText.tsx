// The owner's own words, kept on screen while Claude reads them. Each phrase a profile field
// came from is a span; when that field lands, its phrase lights up in teal, and it stays
// lit. Hovering or focusing a tile marks its phrase as "active" (the thread's other end).
import { forwardRef, useMemo } from "react";

export type Quote = { path: string; quote: string };

/** Where a quote sits in the text. Tolerates punctuation and spacing differences, like the server's check. */
export function findQuote(text: string, quote: string): [number, number] | undefined {
  const words = quote.normalize("NFC").split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean);
  if (!words.length) return undefined;
  const esc = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(esc.join("[^\\p{L}\\p{N}\\p{M}]+"), "iu");
  const m = re.exec(text.normalize("NFC"));
  return m ? [m.index, m.index + m[0].length] : undefined;
}

type Seg = { text: string; paths: string[] };

function segments(text: string, quotes: Quote[]): Seg[] {
  const src = text.normalize("NFC");
  const cuts = new Set<number>([0, src.length]);
  const ranges: { path: string; a: number; b: number }[] = [];
  for (const q of quotes) {
    const r = findQuote(src, q.quote);
    if (!r) continue;
    ranges.push({ path: q.path, a: r[0], b: r[1] });
    cuts.add(r[0]);
    cuts.add(r[1]);
  }
  const points = [...cuts].sort((x, y) => x - y);
  const out: Seg[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const paths = ranges.filter((r) => r.a <= a && r.b >= b).map((r) => r.path);
    out.push({ text: src.slice(a, b), paths });
  }
  return out;
}

export const SourceText = forwardRef<
  HTMLDivElement,
  { text: string; quotes: Quote[]; lit: Set<string>; active?: string | null; lang?: string; id?: string; labelledBy?: string }
>(function SourceText({ text, quotes, lit, active, lang, id, labelledBy }, ref) {
  const segs = useMemo(() => segments(text, quotes), [text, quotes]);
  return (
    <div
      ref={ref}
      id={id}
      lang={lang}
      role="region"
      aria-labelledby={labelledBy}
      className="cs-source scroll-mt-24 whitespace-pre-wrap break-words px-5 pt-5 pb-3 text-body text-ink lg:text-lede"
    >
      {segs.map((s, i) => {
        if (!s.paths.length) return <span key={i}>{s.text}</span>;
        const on = s.paths.some((p) => lit.has(p));
        const hot = !!active && s.paths.includes(active);
        return (
          <span key={i} data-q={s.paths.join(" ")} className={"cs-q" + (on ? " is-lit" : "") + (hot ? " is-active" : "")}>
            {s.text}
          </span>
        );
      })}
    </div>
  );
});

/** Screen rects of the phrase a field came from (several when it wraps). */
export function quoteRects(root: HTMLElement | null, path: string): DOMRect[] {
  if (!root) return [];
  const out: DOMRect[] = [];
  root.querySelectorAll<HTMLElement>("[data-q]").forEach((el) => {
    if (el.dataset.q!.split(" ").includes(path)) out.push(...Array.from(el.getClientRects()));
  });
  return out;
}
