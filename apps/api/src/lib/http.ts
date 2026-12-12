// Route helpers: Zod validation in and out, admin guard, error mapping.
import type { Context, MiddlewareHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import type { AppEnv } from "../context.js";
import { ClaudeRefusalError, StructuredOutputError } from "./claude.js";
import { FixtureMissingError, MissingKeyError } from "./provider.js";
import { UnknownSourceIndexError } from "./sources.js";
import { SpendCeilingError } from "./limits.js";

/**
 * Validate a request part with Zod; on failure respond 400 with the issues.
 *   app.get("/x", validate("query", Schema), (c) => { const q = c.req.valid("query"); ... })
 */
export function validate<T extends z.ZodType, Target extends "json" | "query" | "param" | "header" | "form">(
  target: Target,
  schema: T,
) {
  return zValidator(target, schema, (result, c) => {
    if (!result.success) {
      return c.json({ error: "invalid_request", target, issues: result.error.issues }, 400);
    }
  });
}

/** Validate a response body against its schema before sending (throws 500 on a mismatch). */
export function sendJson<T extends z.ZodType>(
  c: Context,
  schema: T,
  body: z.input<T>,
  status: 200 | 201 = 200,
  contentType = "application/json",
) {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new HTTPException(500, { message: `Response failed validation: ${z.prettifyError(parsed.error)}` });
  }
  return c.body(JSON.stringify(parsed.data), status, { "Content-Type": `${contentType}; charset=UTF-8` });
}

/** Requires `Authorization: Bearer $ADMIN_TOKEN`. With no ADMIN_TOKEN set, admin routes are closed. */
export const requireAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
  const token = c.get("ctx").env.ADMIN_TOKEN;
  const header = c.req.header("authorization") ?? "";
  if (!token || header !== `Bearer ${token}`) {
    return c.json({ error: "unauthorized" }, 401);
  }
  await next();
};

/** Maps known errors to calm JSON responses. */
export function errorResponse(err: unknown, c: Context) {
  if (err instanceof HTTPException) {
    return c.json({ error: err.message || "error" }, err.status);
  }
  if (err instanceof z.ZodError) {
    return c.json({ error: "invalid_request", issues: err.issues }, 400);
  }
  if (err instanceof SpendCeilingError) {
    return c.json({ error: "daily_limit", message: err.message }, 429);
  }
  if (err instanceof MissingKeyError) {
    return c.json({ error: "provider_not_configured", message: err.message }, 503);
  }
  if (err instanceof FixtureMissingError) {
    return c.json({ error: "fixture_missing", message: err.message }, 503);
  }
  if (err instanceof StructuredOutputError || err instanceof UnknownSourceIndexError) {
    return c.json({ error: "model_output_invalid", message: err.message }, 502);
  }
  if (err instanceof ClaudeRefusalError) {
    return c.json({ error: "model_declined", message: err.message }, 502);
  }
  console.error(err);
  return c.json({ error: "internal_error" }, 500);
}
