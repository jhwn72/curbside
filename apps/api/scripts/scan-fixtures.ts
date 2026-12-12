// Checks apps/api/fixtures/ before a commit: fails on anything that looks like a credential,
// and lists email addresses that aren't on a reserved example domain so a person can review them
// (court and news pages can contain public contact addresses).
//   pnpm --filter @curbside/api script scripts/scan-fixtures.ts
// Also compares every file against the key values in this process's environment (apps/api/.env),
// without printing them.
import fs from "node:fs";
import path from "node:path";
import { API_ROOT } from "../src/env.js";

const dir = process.argv[2] ? path.resolve(process.argv[2]) : path.join(API_ROOT, "fixtures");

const SECRET_PATTERNS: [string, RegExp][] = [
  ["Anthropic key", /sk-ant-[A-Za-z0-9_-]{16,}/],
  ["Tavily key", /tvly-[A-Za-z0-9_-]{16,}/],
  ["Resend key", /\bre_[A-Za-z0-9]{20,}/],
  ["CourtListener token header", /Token [0-9a-f]{40}/],
  ["Authorization header", /"authorization"\s*:/i],
  ["x-api-key header", /"x-api-key"\s*:/i],
  ["Bearer token", /Bearer [A-Za-z0-9._-]{20,}/],
];
const KEY_NAMES = ["ANTHROPIC_API_KEY", "TAVILY_API_KEY", "COURTLISTENER_TOKEN", "RESEND_API_KEY", "ADMIN_TOKEN", "SESSION_SECRET", "GEOCODIO_API_KEY"];
const keyValues = KEY_NAMES.map((k) => [k, process.env[k]?.trim()] as const).filter(([, v]) => v && v.length >= 8);
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const EXAMPLE_DOMAIN = /@([a-z0-9-]+\.)*(example(\.(com|org|net))?|invalid|test|localhost)$/i;

function* walk(d: string): Generator<string> {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) yield* walk(p);
    else yield p;
  }
}

let files = 0;
const problems: string[] = [];
const emails = new Map<string, Set<string>>();
for (const file of walk(dir)) {
  files++;
  const rel = path.relative(dir, file);
  const text = fs.readFileSync(file, "utf8");
  for (const [name, re] of SECRET_PATTERNS) if (re.test(text)) problems.push(`${rel}: looks like a ${name}`);
  for (const [name, value] of keyValues) if (text.includes(value!)) problems.push(`${rel}: contains the value of ${name}`);
  for (const m of text.match(EMAIL) ?? []) {
    if (EXAMPLE_DOMAIN.test(m) || /\.(png|jpe?g|gif|svg|webp)$/i.test(m)) continue;
    if (!emails.has(m)) emails.set(m, new Set());
    emails.get(m)!.add(rel);
  }
}

console.log(`Scanned ${files} files in ${path.relative(process.cwd(), dir) || "."}; checked ${keyValues.length} key values from the environment.`);
if (emails.size) {
  console.log(`\nEmail addresses to review (${emails.size}):`);
  for (const [m, where] of emails) console.log(`  ${m}  (${[...where].slice(0, 3).join(", ")}${where.size > 3 ? ", …" : ""})`);
}
if (problems.length) {
  console.error(`\nPossible credentials (${problems.length}):`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log("\nNo credentials found.");
