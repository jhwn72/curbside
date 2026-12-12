// Shows each template in the browser: pnpm --filter @curbside/emails preview [input.json]
// Add ?lang= to see a language, such as /weekly?lang=vi.
// The optional file holds one AlertEmailInput from the real pipeline. Nothing is ever sent.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { matchLocale, type Locale } from "../src/strings";
import { findProblems, placeholderInput, renderAlertEmail, type AlertEmailInput } from "../src/index";

const languages: Record<Locale, string> = {
  en: "English", vi: "Tiếng Việt", es: "Español", ko: "한국어", "zh-Hans": "简体中文", "zh-Hant": "繁體中文",
};
const kinds = ["first", "instant", "weekly"] as const;
// pnpm runs scripts from the package folder; INIT_CWD is where the command was typed.
const file = process.argv[2] && resolve(process.env.INIT_CWD ?? ".", process.argv[2]);
const port = Number(process.env.PORT ?? 3100);
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

const inputFor = (kind: AlertEmailInput["kind"]): AlertEmailInput =>
  file ? { ...JSON.parse(readFileSync(file, "utf8")), kind } : placeholderInput(kind);

createServer(async (req, res) => {
  const { pathname, searchParams } = new URL(req.url ?? "/", "http://localhost");
  const kind = kinds.find((k) => pathname === `/${k}`) ?? "first";
  if (pathname !== "/" && pathname !== `/${kind}`) return void res.writeHead(404).end("Not found");
  try {
    const input = inputFor(kind);
    const lang = searchParams.get("lang");
    if (lang) input.profile.owner_language = lang;
    const shown = matchLocale(input.profile.owner_language);
    const email = await renderAlertEmail(input, { dashboardUrl: "https://placeholder.invalid/dashboard" });
    const problems = findProblems(input);
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(`<!doctype html><html lang="en">
<meta name="viewport" content="width=device-width"><title>${esc(kind)} alert preview</title>
<style>:root{color-scheme:light}body{font:16px system-ui;margin:20px;color:#14233C;background:#FFFBF5}nav{margin-bottom:8px}a{color:#0B5F59;margin-right:16px}a[aria-current]{font-weight:700}iframe{width:100%;height:1000px;border:1px solid #E3E1DF;border-radius:28px}pre{white-space:pre-wrap;background:#F3EEE6;border-radius:18px;padding:20px}</style>
<nav aria-label="Email">${kinds.map((k) => `<a href="/${k}?lang=${shown}"${k === kind ? ' aria-current="page"' : ""}>${k}</a>`).join("")}</nav>
<nav aria-label="Language">${(Object.keys(languages) as Locale[]).map((l) => `<a href="/${kind}?lang=${l}" lang="${l}"${l === shown ? ' aria-current="page"' : ""}>${languages[l]}</a>`).join("")}</nav>
<p>${file ? `Data: ${esc(file)}` : "Placeholder data, for layout only."} ${problems.length ? `<strong>Would not send:</strong> ${esc(problems.join("; "))}` : ""}</p>
<p><strong>Subject:</strong> ${esc(email.subject)}</p>
<iframe title="HTML version" sandbox srcdoc="${esc(email.html)}"></iframe>
<h2>Plain-text version</h2><pre>${esc(email.text)}</pre></html>`);
  } catch (error) {
    res.writeHead(500, { "content-type": "text/plain" }).end(String(error));
  }
}).listen(port, "127.0.0.1", () => console.log(`Email preview: http://localhost:${port}`));
