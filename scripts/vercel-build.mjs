#!/usr/bin/env node
// Builds the Vercel deployment as a Build Output API v3 folder (.vercel/output):
//   static/                 the web app (apps/web/dist)
//   functions/api.func/     the API bundled into one file, better-sqlite3's
//                           linux prebuild, SQL migrations and the seed DB
//   config.json             /v1/* and /health -> the API, /dev/* -> 404, SPA fallback
//
// Runs as the Vercel build command (vercel.json) and locally before
// `vercel deploy --prebuilt`. The seed DB is apps/api/seed/curbside.sqlite
// (gitignored, made by scripts/vercel-seed.sh); without it the API starts
// with an empty database and says so in the build log.
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const api = path.join(root, "apps/api");
const out = path.join(root, ".vercel/output");
const fn = path.join(out, "functions/api.func");
const requireApi = createRequire(path.join(api, "package.json"));
const nodeMajor = process.versions.node.split(".")[0];

const run = (cmd) => execSync(cmd, { cwd: root, stdio: "inherit" });

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(fn, { recursive: true });

// 1. Web app
run("pnpm --filter @curbside/web build");
fs.cpSync(path.join(root, "apps/web/dist"), path.join(out, "static"), { recursive: true });

// 2. API bundle. Route modules are imported statically here because the
//    bundle can't scan src/ at runtime the way src/modules.ts does in dev.
const src = path.join(api, "src");
const folders = fs
  .readdirSync(src, { withFileTypes: true })
  .filter((d) => d.isDirectory() && fs.existsSync(path.join(src, d.name, "routes.ts")))
  .map((d) => d.name)
  .sort();
const entry = [
  `import path from "node:path";`,
  `import { fileURLToPath } from "node:url";`,
  `import { getRequestListener } from "@hono/node-server";`,
  `import { createVercelApp } from "./src/vercel.ts";`,
  ...folders.map((f, i) => `import m${i} from "./src/${f}/routes.ts";`),
  `const { app } = createVercelApp([${folders.map((_, i) => `m${i}`).join(", ")}], { bundleDir: path.dirname(fileURLToPath(import.meta.url)) });`,
  `export default getRequestListener(app.fetch);`,
].join("\n");

const esbuild = requireApi("esbuild");
await esbuild.build({
  stdin: { contents: entry, resolveDir: api, sourcefile: "vercel-entry.ts", loader: "ts" },
  bundle: true,
  platform: "node",
  format: "esm",
  target: `node${nodeMajor}`,
  outfile: path.join(fn, "index.mjs"),
  external: ["better-sqlite3", "kerberos"], // kerberos: optional proxy auth in @tavily/core, never used
  // Some dependencies still call require(); give the ESM bundle one.
  banner: { js: `import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);` },
  logLevel: "warning",
});
console.log(`API bundled with modules: ${folders.join(", ")}`);

// 3. better-sqlite3: JS + the linux-x64 prebuild only.
const bsq = path.dirname(requireApi.resolve("better-sqlite3/package.json"));
const bsqOut = path.join(fn, "node_modules/better-sqlite3");
fs.mkdirSync(path.join(bsqOut, "prebuilds"), { recursive: true });
fs.cpSync(path.join(bsq, "lib"), path.join(bsqOut, "lib"), { recursive: true });
fs.copyFileSync(path.join(bsq, "package.json"), path.join(bsqOut, "package.json"));
fs.copyFileSync(path.join(bsq, "prebuilds/linux-x64.node"), path.join(bsqOut, "prebuilds/linux-x64.node"));

// 4. Migrations, same layout as src/ (src/db/index.ts reads CURBSIDE_SRC_DIR).
for (const dir of fs.readdirSync(src)) {
  const m = path.join(src, dir, "migrations");
  if (fs.existsSync(m)) fs.cpSync(m, path.join(fn, "src", dir, "migrations"), { recursive: true });
}

// 5. Seed database
const seed = path.join(api, "seed/curbside.sqlite");
if (fs.existsSync(seed)) {
  fs.copyFileSync(seed, path.join(fn, "seed.sqlite"));
  console.log(`Seed DB included (${(fs.statSync(seed).size / 1024).toFixed(0)} KB)`);
} else {
  console.warn("WARNING: apps/api/seed/curbside.sqlite not found. The API will start with an EMPTY database. Run scripts/vercel-seed.sh first.");
}

fs.writeFileSync(
  path.join(fn, ".vc-config.json"),
  JSON.stringify(
    {
      runtime: `nodejs${nodeMajor}.x`,
      handler: "index.mjs",
      launcherType: "Nodejs",
      shouldAddHelpers: false,
      supportsResponseStreaming: true,
      maxDuration: 300,
      // Hobby runs one region; San Francisco is closest to Orange County.
      regions: ["sfo1"],
    },
    null,
    2,
  ),
);
fs.writeFileSync(path.join(fn, "package.json"), JSON.stringify({ type: "module" }));

// 6. Routes
fs.writeFileSync(
  path.join(out, "config.json"),
  JSON.stringify(
    {
      version: 3,
      routes: [
        { src: "^/(?:v1(?:/.*)?|health)$", dest: "/api" },
        // Dev tools (usage, outbox) are never public.
        { src: "^/dev(?:/.*)?$", status: 404, dest: "/404.html" },
        { src: "^/assets/(.*)$", headers: { "Cache-Control": "public, max-age=31536000, immutable" }, continue: true },
        { handle: "filesystem" },
        { src: "^/(.*)$", dest: "/index.html" },
      ],
    },
    null,
    2,
  ),
);
console.log(`Build output written to ${path.relative(root, out)}`);
