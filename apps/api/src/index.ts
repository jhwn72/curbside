// API entry point (John). The Hono server is built here; Jerry's modules under
// src/rules, src/programs, src/applicability and src/alerts get mounted from this file.
import { BRAND } from "@curbside/shared";

export const SERVICE = `${BRAND.name} API`;
