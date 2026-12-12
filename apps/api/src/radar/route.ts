// POST /v1/admin/refresh?job=lawsuits (admin token only). Framework-free (Fetch Request/Response)
// so the Hono server can mount it with: app.post("/v1/admin/refresh", (c) => handleAdminRefresh(c.req.raw, deps))
// job=rules belongs to Jerry's rule radar; the server should route that job to src/rules.
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { formatReport, refreshLawsuits, type RadarDeps } from "./run";
import { SOURCE_IDS, type SourceId } from "./schema";

const Query = z.object({
  job: z.literal("lawsuits"),
  months: z.coerce.number().int().min(1).max(60).optional(),
  sources: z.string().optional(),
});

function tokenOk(header: string | null, expected: string | undefined): boolean {
  if (!expected || !header) return false;
  const got = header.replace(/^Bearer\s+/i, "");
  const a = Buffer.from(got), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function handleAdminRefresh(req: Request, deps: RadarDeps, adminToken = process.env.ADMIN_TOKEN): Promise<Response> {
  if (req.method !== "POST") return Response.json({ error: "method not allowed" }, { status: 405 });
  if (!tokenOk(req.headers.get("authorization"), adminToken)) return Response.json({ error: "unauthorized" }, { status: 401 });
  const parsed = Query.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) return Response.json({ error: "expected ?job=lawsuits", details: parsed.error.issues }, { status: 400 });
  const sources = parsed.data.sources?.split(",").filter((s) => (SOURCE_IDS as string[]).includes(s)) as SourceId[] | undefined;
  const report = await refreshLawsuits(deps, { months: parsed.data.months, sources });
  deps.log?.(formatReport(report));
  return Response.json(report);
}
