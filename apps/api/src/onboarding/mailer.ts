// Magic-link email. Uses only the core `emails` table (Jerry owns templates,
// alerts and the dispatcher): one row with kind 'magic_link'.
// - Without RESEND_API_KEY or EMAIL_FROM, or in fixture mode, the row stays
//   status 'outbox' and the link is readable at /dev/outbox (brief 3.3, 10).
// - With both set, it is sent through Resend right away and marked 'sent' or 'failed'.
// The body is a plain message in the owner's language, not an alert template.
import crypto from "node:crypto";
import { BRAND } from "@curbside/shared";
import type { AppContext } from "../context.js";
import { nowIso } from "../db/index.js";

const STRINGS: Record<string, { subject: string; body: string; button: string; ignore: string }> = {
  en: {
    subject: `Confirm your email for ${BRAND.name}`,
    body: "Tap the link to confirm your email and open your business profile. The link works once and expires in 24 hours.",
    button: "Confirm and open my profile",
    ignore: "If you didn't ask for this, you can ignore this email.",
  },
  vi: {
    subject: `Xác nhận email cho ${BRAND.name}`,
    body: "Bấm vào đường dẫn để xác nhận email và mở hồ sơ cửa tiệm của bạn. Đường dẫn chỉ dùng được một lần và hết hạn sau 24 giờ.",
    button: "Xác nhận và mở hồ sơ",
    ignore: "Nếu bạn không yêu cầu, bạn có thể bỏ qua email này.",
  },
  es: {
    subject: `Confirme su correo para ${BRAND.name}`,
    body: "Toque el enlace para confirmar su correo y abrir el perfil de su negocio. El enlace funciona una sola vez y vence en 24 horas.",
    button: "Confirmar y abrir mi perfil",
    ignore: "Si usted no pidió esto, puede ignorar este correo.",
  },
  ko: {
    subject: `${BRAND.name} 이메일 확인`,
    body: "링크를 눌러 이메일을 확인하고 가게 프로필을 여세요. 링크는 한 번만 쓸 수 있고 24시간 후 만료됩니다.",
    button: "확인하고 프로필 열기",
    ignore: "요청하지 않으셨다면 이 이메일은 무시하셔도 됩니다.",
  },
  "zh-Hans": {
    subject: `确认您在 ${BRAND.name} 的邮箱`,
    body: "点击链接确认邮箱并打开您的店铺资料。链接只能使用一次，24 小时后失效。",
    button: "确认并打开资料",
    ignore: "如果这不是您本人的请求，请忽略此邮件。",
  },
  "zh-Hant": {
    subject: `確認您在 ${BRAND.name} 的電子郵件`,
    body: "點擊連結確認電子郵件並打開您的店鋪資料。連結只能使用一次，24 小時後失效。",
    button: "確認並打開資料",
    ignore: "如果這不是您本人的請求，請忽略此郵件。",
  },
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function magicLinkEmail(link: string, lang: string) {
  const t = STRINGS[lang] ?? STRINGS.en!;
  const text = `${t.body}\n\n${link}\n\n${t.ignore}`;
  const html = `<!doctype html><html lang="${esc(lang)}"><body style="font-family:system-ui,sans-serif;font-size:17px;line-height:1.5;color:#1b2a41">
<p>${esc(t.body)}</p>
<p><a href="${esc(link)}" style="display:inline-block;padding:12px 20px;background:#0f766e;color:#fff;border-radius:999px;text-decoration:none">${esc(t.button)}</a></p>
<p style="font-size:14px;color:#4a5568">${esc(t.ignore)}</p>
</body></html>`;
  return { subject: t.subject, text, html };
}

export type MailResult = { email_id: string; status: "outbox" | "sent" | "failed" };

export async function sendMagicLink(
  ctx: AppContext,
  opts: { businessId: string; to: string; link: string; lang: string },
  fetchImpl: typeof fetch = fetch,
): Promise<MailResult> {
  const { subject, text, html } = magicLinkEmail(opts.link, opts.lang);
  const id = crypto.randomUUID();
  ctx.db
    .prepare("INSERT INTO emails (id, business_id, kind, to_email, subject, html, text, status) VALUES (?, ?, 'magic_link', ?, ?, ?, ?, 'outbox')")
    .run(id, opts.businessId, opts.to, subject, html, text);

  const { RESEND_API_KEY, EMAIL_FROM, CURBSIDE_FIXTURES } = ctx.env;
  if (!RESEND_API_KEY || !EMAIL_FROM || CURBSIDE_FIXTURES === "1") return { email_id: id, status: "outbox" };

  try {
    const res = await fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": id },
      body: JSON.stringify({ from: EMAIL_FROM, to: [opts.to], subject, html, text }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`Resend answered ${res.status}`);
    const body = (await res.json().catch(() => ({}))) as { id?: string };
    ctx.db.prepare("UPDATE emails SET status = 'sent', provider_id = ?, sent_at = ? WHERE id = ?").run(body.id ?? null, nowIso(), id);
    return { email_id: id, status: "sent" };
  } catch (err) {
    // Only the message is kept; Resend bodies can repeat the address.
    ctx.db.prepare("UPDATE emails SET status = 'failed', error = ? WHERE id = ?").run((err as Error).message.slice(0, 200), id);
    return { email_id: id, status: "failed" };
  }
}
