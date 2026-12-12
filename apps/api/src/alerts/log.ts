/** Logs a problem without leaking an email address that an error message might repeat. */
export function logError(what: string, error: unknown) {
  const detail = error instanceof Error ? `${error.name}: ${error.message}` : "unknown error";
  console.error(`[alerts] ${what}: ${detail.replace(/\S+@\S+/g, "[email]")}`);
}
