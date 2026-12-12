// Claude client: structured output through one tool call, validated with Zod.
//
//   const { data } = await ctx.claude.structured({
//     model: MODELS.sonnet,
//     system: "...",
//     prompt: "...",
//     tool: { name: "record_profile", description: "...", schema: ProfileSchema },
//     onPartial: (snapshot) => stream.write(snapshot),   // optional: live tool-call JSON
//   });
//
// How it works:
// - The request always streams, with eager_input_streaming on the tool, so
//   `onPartial` receives the growing tool-input JSON as Claude writes it
//   (onboarding uses this to fill the profile card field by field).
// - tool_choice is "auto" (Sonnet/Haiku 5.5 reject forced tool choice), and the
//   prompt tells Claude to answer only by calling the tool.
// - The final input is validated with the Zod schema. If it is missing, cut off
//   or invalid, the call is retried once with the validation error sent back
//   as a tool_result, then fails with StructuredOutputError.
// - Goes through ProviderRuntime, so it is cached, logged to `usage`, and
//   replayed/recorded in fixture mode. On cache/fixture hits `onPartial` gets
//   the final value once.
// - Claude Sonnet 5.5 calls use the server-side refusal fallback by default
//   (beta `server-side-fallback-2026-07-01`, `fallbacks: "default"`); turn off
//   with CLAUDE_FALLBACKS=0.
import Anthropic from "@anthropic-ai/sdk";
import type {
  BetaMessage,
  BetaMessageParam,
  MessageCreateParams,
} from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { z } from "zod";
import { MissingKeyError, type ProviderRuntime } from "./provider.js";

export const MODELS = {
  /** Profile extraction, record extraction, applicability (brief 6.1). */
  sonnet: "claude-sonnet-5-5",
  /** Fast triage and issue normalization. */
  haiku: "claude-haiku-5-5",
} as const;
export type ClaudeModel = (typeof MODELS)[keyof typeof MODELS];

const FALLBACK_BETA = "server-side-fallback-2026-07-01";

export type StreamParams = MessageCreateParams;

/**
 * The single network seam. The real one wraps the SDK; tests pass a fake.
 * `onInputJson` receives the parsed snapshot of the tool input so far.
 */
export interface ClaudeTransport {
  send(params: StreamParams, onInputJson?: (snapshot: unknown) => void): Promise<BetaMessage>;
}

export function sdkTransport(apiKey: string | undefined): ClaudeTransport {
  let client: Anthropic | undefined;
  return {
    async send(params, onInputJson) {
      if (!apiKey) throw new MissingKeyError("ANTHROPIC_API_KEY");
      client ??= new Anthropic({ apiKey });
      const stream = client.beta.messages.stream(params);
      if (onInputJson) stream.on("inputJson", (_delta, snapshot) => onInputJson(snapshot));
      return await stream.finalMessage();
    },
  };
}

export type StructuredRequest<S extends z.ZodType> = {
  model: ClaudeModel;
  system?: string;
  /** Shorthand for a single user message. */
  prompt?: string;
  messages?: BetaMessageParam[];
  tool: { name: string; description: string; schema: S };
  maxTokens?: number;
  effort?: "low" | "medium" | "high" | "xhigh" | "max";
  /** Called with the partial tool input while streaming. */
  onPartial?: (snapshot: unknown) => void;
  /** Cache TTL in hours (null = forever, 0 = no cache). Default from CACHE_TTL_HOURS. */
  ttlHours?: number | null;
  /** Extra values that should change the cache key but aren't in the prompt. */
  cacheTag?: string;
};

export type StructuredResult<T> = {
  data: T;
  source: "live" | "cache" | "fixture";
  /** How many requests were sent (1, or 2 after a retry). 0 on cache/fixture hits. */
  attempts: number;
};

export class StructuredOutputError extends Error {
  constructor(
    message: string,
    readonly lastInput: unknown,
  ) {
    super(message);
    this.name = "StructuredOutputError";
  }
}

export class ClaudeRefusalError extends Error {
  constructor(readonly category: string | null | undefined) {
    super(`Claude declined the request${category ? ` (${category})` : ""}.`);
    this.name = "ClaudeRefusalError";
  }
}

type Attempt = { ok: true; data: unknown } | { ok: false; error: string; input: unknown; toolUseId?: string };

export class ClaudeClient {
  constructor(
    private readonly runtime: ProviderRuntime,
    private readonly transport: ClaudeTransport,
    private readonly opts: { fallbacks: boolean } = { fallbacks: true },
  ) {}

  async structured<S extends z.ZodType>(req: StructuredRequest<S>): Promise<StructuredResult<z.output<S>>> {
    const messages: BetaMessageParam[] =
      req.messages ?? [{ role: "user", content: req.prompt ?? "" }];
    if (messages.length === 0 || (req.prompt === undefined && !req.messages)) {
      throw new Error("structured() needs prompt or messages");
    }
    const inputSchema = toolInputSchema(req.tool.schema);
    const system = [
      req.system?.trim(),
      `Answer only by calling the \`${req.tool.name}\` tool exactly once. Do not reply with plain text.`,
    ]
      .filter(Boolean)
      .join("\n\n");

    const base: StreamParams = {
      model: req.model,
      max_tokens: req.maxTokens ?? 16000,
      system,
      tools: [
        {
          name: req.tool.name,
          description: req.tool.description,
          input_schema: inputSchema as Anthropic.Beta.BetaTool.InputSchema,
          eager_input_streaming: true,
        },
      ],
      tool_choice: { type: "auto" },
      messages,
      ...(req.effort ? { output_config: { effort: req.effort } } : {}),
      ...(this.opts.fallbacks && req.model === MODELS.sonnet
        ? { betas: [FALLBACK_BETA], fallbacks: "default" as const }
        : {}),
    };

    let attempts = 0;
    const result = await this.runtime.call({
      provider: "claude",
      operation: `structured:${req.tool.name}`,
      model: req.model,
      ttlHours: req.ttlHours,
      request: { params: base, cacheTag: req.cacheTag },
      live: async () => {
        const usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 };
        let params = base;
        let last: Attempt | undefined;
        for (let i = 0; i < 2; i++) {
          attempts++;
          const msg = await this.transport.send(params, req.onPartial);
          usage.inputTokens += msg.usage.input_tokens ?? 0;
          usage.outputTokens += msg.usage.output_tokens ?? 0;
          usage.cacheReadTokens += msg.usage.cache_read_input_tokens ?? 0;
          last = readAttempt(msg, req.tool.name, req.tool.schema);
          if (last.ok) return { value: last.data, usage: { model: req.model, ...usage } };
          params = { ...params, messages: [...params.messages, ...retryTurn(msg, last)] };
        }
        const failed = last as Extract<Attempt, { ok: false }>;
        throw new StructuredOutputError(
          `Claude did not return a valid ${req.tool.name} after a retry: ${failed.error}`,
          failed.input,
        );
      },
    });

    // Cached and replayed values are validated too, so a schema change can't let stale shapes through.
    const data = req.tool.schema.parse(result.value) as z.output<S>;
    if (result.source !== "live") req.onPartial?.(data);
    return { data, source: result.source, attempts };
  }
}

/** JSON Schema for a Zod schema, in the form the tools API takes. */
export function toolInputSchema(schema: z.ZodType): Record<string, unknown> {
  const json = z.toJSONSchema(schema, { target: "draft-2020-12", io: "input" }) as Record<string, unknown>;
  delete json.$schema;
  if (json.type !== "object") {
    throw new Error("A structured-output tool schema must be a z.object(...)");
  }
  return json;
}

function readAttempt(msg: BetaMessage, toolName: string, schema: z.ZodType): Attempt {
  if (msg.stop_reason === "refusal") {
    throw new ClaudeRefusalError(msg.stop_details?.category ?? null);
  }
  const block = msg.content.find((b) => b.type === "tool_use" && b.name === toolName);
  if (!block || block.type !== "tool_use") {
    return { ok: false, error: `no ${toolName} tool call in the reply`, input: undefined };
  }
  if (msg.stop_reason === "max_tokens") {
    return {
      ok: false,
      error: "the tool input was cut off at max_tokens; send a shorter, complete input",
      input: block.input,
      toolUseId: block.id,
    };
  }
  const parsed = schema.safeParse(block.input);
  if (!parsed.success) {
    return { ok: false, error: z.prettifyError(parsed.error), input: block.input, toolUseId: block.id };
  }
  return { ok: true, data: parsed.data };
}

/** Append-only retry: echo the assistant turn, then explain what was wrong. */
function retryTurn(msg: BetaMessage, failed: Extract<Attempt, { ok: false }>): BetaMessageParam[] {
  const assistant = { role: "assistant", content: msg.content } as unknown as BetaMessageParam;
  const text = `That was not valid: ${failed.error}. Call the tool again with a complete, valid input.`;
  if (failed.toolUseId) {
    return [
      assistant,
      { role: "user", content: [{ type: "tool_result", tool_use_id: failed.toolUseId, is_error: true, content: text }] },
    ];
  }
  return [assistant, { role: "user", content: text }];
}
