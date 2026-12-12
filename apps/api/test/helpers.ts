// Test helpers: in-memory SQLite, fake provider transports, temp fixtures dir.
// No real records here: tests use made-up strings that are not lawsuits or rules.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { BetaMessage } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { createContext, type ContextOverrides } from "../src/context.js";
import { openDb } from "../src/db/index.js";
import { loadEnv } from "../src/env.js";
import type { ClaudeTransport, StreamParams } from "../src/lib/claude.js";

export function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "curbside-test-"));
}

/** A test-only HMAC key long enough for production mode. Not a real secret. */
export const TEST_SECRET = "test-secret-not-real-0123456789abcdef";

export function testContext(envOverrides: Record<string, string> = {}, o: ContextOverrides = {}) {
  const env = loadEnv({
    NODE_ENV: "test",
    // Production-mode tests need a secret (src/env.ts refuses to start without one).
    SESSION_SECRET: TEST_SECRET,
    DATABASE_PATH: ":memory:",
    FIXTURES_DIR: tempDir(),
    ...envOverrides,
  });
  return createContext(env, { db: openDb(":memory:"), ...o });
}

/** A Claude reply that calls `name` with `input`. */
export function toolReply(name: string, input: unknown, stop: BetaMessage["stop_reason"] = "tool_use"): BetaMessage {
  return {
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: "claude-sonnet-5-5",
    content: [{ type: "tool_use", id: `toolu_${Math.random().toString(36).slice(2)}`, name, input }],
    stop_reason: stop,
    stop_sequence: null,
    usage: { input_tokens: 100, output_tokens: 20 },
  } as unknown as BetaMessage;
}

export function textReply(text: string): BetaMessage {
  return {
    ...toolReply("x", {}),
    content: [{ type: "text", text, citations: null }],
    stop_reason: "end_turn",
  } as unknown as BetaMessage;
}

/** Fake transport that returns queued replies and records every request. */
export function fakeClaude(replies: BetaMessage[]) {
  const calls: StreamParams[] = [];
  const transport: ClaudeTransport = {
    async send(params, onInputJson) {
      calls.push(structuredClone(params));
      const next = replies.shift();
      if (!next) throw new Error("fakeClaude: no reply queued");
      const tool = next.content.find((b) => b.type === "tool_use");
      if (tool && tool.type === "tool_use") onInputJson?.(tool.input);
      return next;
    },
  };
  return { transport, calls };
}
