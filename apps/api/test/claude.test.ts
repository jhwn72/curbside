import { describe, expect, it } from "vitest";
import { z } from "zod";
import { MODELS, ClaudeRefusalError, StructuredOutputError } from "../src/lib/claude.js";
import { usageSummary } from "../src/lib/provider.js";
import { fakeClaude, testContext, textReply, toolReply } from "./helpers.js";

const Pet = z.object({ name: z.string(), legs: z.number().int() });
const tool = { name: "record_pet", description: "Record the pet.", schema: Pet };

describe("ClaudeClient.structured", () => {
  it("returns validated tool input and streams partials", async () => {
    const fake = fakeClaude([toolReply("record_pet", { name: "Mochi", legs: 4 })]);
    const ctx = testContext({}, { claudeTransport: fake.transport });
    const partials: unknown[] = [];
    const r = await ctx.claude.structured({
      model: MODELS.sonnet,
      prompt: "My cat Mochi",
      tool,
      onPartial: (p) => partials.push(p),
    });
    expect(r.data).toEqual({ name: "Mochi", legs: 4 });
    expect(r.attempts).toBe(1);
    expect(partials).toHaveLength(1);

    const sent = fake.calls[0]!;
    expect(sent.tool_choice).toEqual({ type: "auto" });
    expect(sent.tools?.[0]).toMatchObject({ name: "record_pet", eager_input_streaming: true });
    expect((sent.tools?.[0] as { input_schema: { required: string[] } }).input_schema.required).toEqual(["name", "legs"]);
    expect(sent.fallbacks).toBe("default");
    expect(sent.betas).toContain("server-side-fallback-2026-07-01");
  });

  it("does not send fallbacks for Haiku", async () => {
    const fake = fakeClaude([toolReply("record_pet", { name: "A", legs: 2 })]);
    const ctx = testContext({}, { claudeTransport: fake.transport });
    await ctx.claude.structured({ model: MODELS.haiku, prompt: "x", tool });
    expect(fake.calls[0]!.fallbacks).toBeUndefined();
  });

  it("retries once on invalid input, sending the error back as a tool_result", async () => {
    const bad = toolReply("record_pet", { name: "Mochi", legs: "four" });
    const fake = fakeClaude([bad, toolReply("record_pet", { name: "Mochi", legs: 4 })]);
    const ctx = testContext({}, { claudeTransport: fake.transport });
    const r = await ctx.claude.structured({ model: MODELS.sonnet, prompt: "x", tool });
    expect(r.data.legs).toBe(4);
    expect(r.attempts).toBe(2);
    const retry = fake.calls[1]!.messages;
    expect(retry).toHaveLength(3);
    expect(retry[1]!.role).toBe("assistant");
    const result = (retry[2]!.content as { type: string; is_error: boolean; tool_use_id: string }[])[0]!;
    expect(result).toMatchObject({ type: "tool_result", is_error: true });
    expect(result.tool_use_id).toBe((bad.content[0] as { id: string }).id);
  });

  it("retries when Claude answers in text instead of calling the tool", async () => {
    const fake = fakeClaude([textReply("Sure!"), toolReply("record_pet", { name: "B", legs: 3 })]);
    const ctx = testContext({}, { claudeTransport: fake.transport });
    const r = await ctx.claude.structured({ model: MODELS.sonnet, prompt: "x", tool });
    expect(r.data.name).toBe("B");
  });

  it("treats a max_tokens cut-off as invalid even if it parses", async () => {
    const fake = fakeClaude([
      toolReply("record_pet", { name: "Mo", legs: 4 }, "max_tokens"),
      toolReply("record_pet", { name: "Mochi", legs: 4 }),
    ]);
    const ctx = testContext({}, { claudeTransport: fake.transport });
    const r = await ctx.claude.structured({ model: MODELS.sonnet, prompt: "x", tool });
    expect(r.data.name).toBe("Mochi");
  });

  it("fails after the second invalid reply", async () => {
    const fake = fakeClaude([toolReply("record_pet", { legs: 1 }), toolReply("record_pet", { legs: 2 })]);
    const ctx = testContext({}, { claudeTransport: fake.transport });
    await expect(ctx.claude.structured({ model: MODELS.sonnet, prompt: "x", tool })).rejects.toBeInstanceOf(
      StructuredOutputError,
    );
    expect(fake.calls).toHaveLength(2);
  });

  it("surfaces refusals without retrying", async () => {
    const refusal = { ...textReply(""), stop_reason: "refusal", stop_details: { category: "cyber" } };
    const fake = fakeClaude([refusal as never]);
    const ctx = testContext({}, { claudeTransport: fake.transport });
    await expect(ctx.claude.structured({ model: MODELS.sonnet, prompt: "x", tool })).rejects.toBeInstanceOf(
      ClaudeRefusalError,
    );
    expect(fake.calls).toHaveLength(1);
  });

  it("repeating the same call within TTL makes zero provider calls", async () => {
    const fake = fakeClaude([toolReply("record_pet", { name: "Mochi", legs: 4 })]);
    const ctx = testContext({}, { claudeTransport: fake.transport });
    const req = { model: MODELS.sonnet, prompt: "My cat Mochi", tool } as const;
    await ctx.claude.structured(req);
    const partials: unknown[] = [];
    const again = await ctx.claude.structured({ ...req, onPartial: (p) => partials.push(p) });
    expect(again.source).toBe("cache");
    expect(again.data).toEqual({ name: "Mochi", legs: 4 });
    expect(partials).toEqual([{ name: "Mochi", legs: 4 }]);
    expect(fake.calls).toHaveLength(1);
    const totals = usageSummary(ctx.db).totals;
    expect(totals.find((t) => t.source === "live")?.calls).toBe(1);
    expect(totals.find((t) => t.source === "cache")?.calls).toBe(1);
  });

  it("without a key, fails with a clear message instead of crashing at boot", async () => {
    const ctx = testContext();
    await expect(ctx.claude.structured({ model: MODELS.sonnet, prompt: "x", tool })).rejects.toThrow(
      /ANTHROPIC_API_KEY is not set/,
    );
  });
});
