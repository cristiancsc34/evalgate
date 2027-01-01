import { z } from "zod";

/**
 * Version of the EvalGate trace format. Bump the minor part for backwards
 * compatible additions and the major part for breaking changes.
 */
export const TRACE_SCHEMA_VERSION = "1.0" as const;

const nonNegativeInt = z.number().int().nonnegative();
const nonNegativeNumber = z.number().nonnegative();

/** Token counts, mapped to the OpenTelemetry GenAI usage attributes. */
export const tokenUsageSchema = z.strictObject({
  inputTokens: nonNegativeInt.optional(),
  outputTokens: nonNegativeInt.optional()
});

const stepBase = {
  /** Zero-based position of the step inside the trace. */
  index: nonNegativeInt,
  /** Milliseconds since the Unix epoch. */
  startedAt: nonNegativeInt.optional(),
  latencyMs: nonNegativeNumber.optional()
};

export const llmCallStepSchema = z.strictObject({
  ...stepBase,
  type: z.literal("llm_call"),
  /** Model used for this call. Falls back to the trace model when omitted. */
  model: z.string().min(1).optional(),
  usage: tokenUsageSchema.optional(),
  costUsd: nonNegativeNumber.optional(),
  finishReason: z.string().optional(),
  outputText: z.string().optional()
});

export const toolCallStepSchema = z.strictObject({
  ...stepBase,
  type: z.literal("tool_call"),
  toolCallId: z.string().min(1),
  toolName: z.string().min(1),
  args: z.record(z.string(), z.unknown())
});

export const toolResultStepSchema = z.strictObject({
  ...stepBase,
  type: z.literal("tool_result"),
  toolCallId: z.string().min(1),
  toolName: z.string().min(1),
  result: z.unknown().optional(),
  error: z.string().optional()
});

export const finalStepSchema = z.strictObject({
  ...stepBase,
  type: z.literal("final"),
  outputText: z.string()
});

export const stepSchema = z.discriminatedUnion("type", [
  llmCallStepSchema,
  toolCallStepSchema,
  toolResultStepSchema,
  finalStepSchema
]);

export const agentTraceSchema = z
  .strictObject({
    schemaVersion: z.literal(TRACE_SCHEMA_VERSION),
    id: z.string().min(1),
    agent: z.string().min(1),
    model: z.string().min(1),
    steps: z.array(stepSchema),
    usage: tokenUsageSchema.optional(),
    costUsd: nonNegativeNumber.optional(),
    latencyMs: nonNegativeNumber.optional(),
    metadata: z.record(z.string(), z.unknown()).optional()
  })
  .superRefine((trace, ctx) => {
    trace.steps.forEach((step, position) => {
      if (step.index !== position) {
        ctx.addIssue({
          code: "custom",
          path: ["steps", position, "index"],
          message: `Expected step index ${position}, received ${step.index}`
        });
      }
    });
  });

export type TokenUsage = z.infer<typeof tokenUsageSchema>;
export type LlmCallStep = z.infer<typeof llmCallStepSchema>;
export type ToolCallStep = z.infer<typeof toolCallStepSchema>;
export type ToolResultStep = z.infer<typeof toolResultStepSchema>;
export type FinalStep = z.infer<typeof finalStepSchema>;
export type Step = z.infer<typeof stepSchema>;
export type AgentTrace = z.infer<typeof agentTraceSchema>;

export interface TraceIssue {
  path: string;
  message: string;
}

export type ParseTraceResult =
  | { success: true; trace: AgentTrace }
  | { success: false; issues: TraceIssue[] };

/** Validates unknown input (for example parsed JSON) against the trace contract. */
export function safeParseTrace(input: unknown): ParseTraceResult {
  const result = agentTraceSchema.safeParse(input);
  if (result.success) {
    return { success: true, trace: result.data };
  }
  return {
    success: false,
    issues: result.error.issues.map((issue) => ({
      path: issue.path.map(String).join("."),
      message: issue.message
    }))
  };
}

/** Validates input and throws a descriptive error when it is not a valid trace. */
export function parseTrace(input: unknown): AgentTrace {
  const result = safeParseTrace(input);
  if (!result.success) {
    const details = result.issues.map((issue) => `${issue.path || "(root)"}: ${issue.message}`).join("; ");
    throw new Error(`Invalid AgentTrace: ${details}`);
  }
  return result.trace;
}

/** JSON Schema for the trace contract, for documentation and external validators. */
export function traceJsonSchema(): Record<string, unknown> {
  return z.toJSONSchema(agentTraceSchema, { io: "input" }) as Record<string, unknown>;
}

export type OtelAttributeValue = string | number;
export type OtelAttributes = Record<string, OtelAttributeValue>;

export interface OtelSpanRecord {
  name: string;
  attributes: OtelAttributes;
}

function putUsage(attributes: OtelAttributes, usage: TokenUsage | undefined): void {
  if (usage?.inputTokens !== undefined) {
    attributes["gen_ai.usage.input_tokens"] = usage.inputTokens;
  }
  if (usage?.outputTokens !== undefined) {
    attributes["gen_ai.usage.output_tokens"] = usage.outputTokens;
  }
}

/**
 * Maps a trace to OpenTelemetry GenAI span records, one per step.
 * Standard attributes: gen_ai.operation.name, gen_ai.request.model,
 * gen_ai.usage.input_tokens, gen_ai.usage.output_tokens, gen_ai.tool.name,
 * gen_ai.tool.call.id, gen_ai.agent.name. EvalGate specific values live
 * under the evalgate.* namespace.
 */
export function traceToOtelSpans(trace: AgentTrace): OtelSpanRecord[] {
  return trace.steps.map((step) => {
    const attributes: OtelAttributes = {
      "gen_ai.agent.name": trace.agent,
      "evalgate.trace.id": trace.id,
      "evalgate.step.index": step.index
    };
    attributes["evalgate.trace.model"] = trace.model;
    if (trace.usage !== undefined) {
      attributes["evalgate.trace.usage"] = JSON.stringify(trace.usage);
    }
    if (trace.costUsd !== undefined) {
      attributes["evalgate.trace.cost_usd"] = trace.costUsd;
    }
    if (trace.latencyMs !== undefined) {
      attributes["evalgate.trace.latency_ms"] = trace.latencyMs;
    }
    if (trace.metadata !== undefined) {
      attributes["evalgate.trace.metadata"] = JSON.stringify(trace.metadata);
    }
    if (step.startedAt !== undefined) {
      attributes["evalgate.started_at"] = step.startedAt;
    }
    if (step.latencyMs !== undefined) {
      attributes["evalgate.latency_ms"] = step.latencyMs;
    }
    switch (step.type) {
      case "llm_call": {
        const model = step.model ?? trace.model;
        attributes["gen_ai.operation.name"] = "chat";
        if (step.model !== undefined) {
          attributes["gen_ai.request.model"] = step.model;
        }
        putUsage(attributes, step.usage);
        if (step.costUsd !== undefined) {
          attributes["evalgate.cost_usd"] = step.costUsd;
        }
        if (step.finishReason !== undefined) {
          attributes["gen_ai.response.finish_reasons"] = step.finishReason;
        }
        if (step.outputText !== undefined) {
          attributes["evalgate.output_text"] = step.outputText;
        }
        return { name: `chat ${model}`, attributes };
      }
      case "tool_call":
        attributes["gen_ai.operation.name"] = "execute_tool";
        attributes["gen_ai.tool.name"] = step.toolName;
        attributes["gen_ai.tool.call.id"] = step.toolCallId;
        attributes["evalgate.tool.phase"] = "call";
        attributes["evalgate.tool.args"] = JSON.stringify(step.args);
        return { name: `execute_tool ${step.toolName}`, attributes };
      case "tool_result":
        attributes["gen_ai.operation.name"] = "execute_tool";
        attributes["gen_ai.tool.name"] = step.toolName;
        attributes["gen_ai.tool.call.id"] = step.toolCallId;
        attributes["evalgate.tool.phase"] = "result";
        if (step.result !== undefined) {
          attributes["evalgate.tool.result"] = JSON.stringify(step.result);
        }
        if (step.error !== undefined) {
          attributes["evalgate.tool.error"] = step.error;
        }
        return { name: `execute_tool ${step.toolName}`, attributes };
      case "final":
        attributes["evalgate.step.type"] = "final";
        attributes["evalgate.output_text"] = step.outputText;
        return { name: "evalgate.final", attributes };
    }
  });
}

function readString(attributes: OtelAttributes, key: string): string | undefined {
  const value = attributes[key];
  return typeof value === "string" ? value : undefined;
}

function readNumber(attributes: OtelAttributes, key: string): number | undefined {
  const value = attributes[key];
  return typeof value === "number" ? value : undefined;
}

function readUsage(attributes: OtelAttributes): TokenUsage | undefined {
  const inputTokens = readNumber(attributes, "gen_ai.usage.input_tokens");
  const outputTokens = readNumber(attributes, "gen_ai.usage.output_tokens");
  if (inputTokens === undefined && outputTokens === undefined) {
    return undefined;
  }
  return {
    ...(inputTokens !== undefined ? { inputTokens } : {}),
    ...(outputTokens !== undefined ? { outputTokens } : {})
  };
}

function requireString(attributes: OtelAttributes, key: string): string {
  const value = readString(attributes, key);
  if (value === undefined) {
    throw new Error(`Missing OTel attribute ${key}`);
  }
  return value;
}

/** Rebuilds a trace from span records produced by traceToOtelSpans. */
export function otelSpansToTrace(spans: readonly OtelSpanRecord[]): AgentTrace {
  const first = spans[0];
  if (first === undefined) {
    throw new Error("Cannot rebuild a trace from zero spans");
  }
  const id = requireString(first.attributes, "evalgate.trace.id");
  const agent = requireString(first.attributes, "gen_ai.agent.name");

  const steps: Step[] = spans.map((span, position) => {
    const a = span.attributes;
    const index = readNumber(a, "evalgate.step.index") ?? position;
    const startedAt = readNumber(a, "evalgate.started_at");
    const latencyMs = readNumber(a, "evalgate.latency_ms");
    const base = {
      index,
      ...(startedAt !== undefined ? { startedAt } : {}),
      ...(latencyMs !== undefined ? { latencyMs } : {})
    };
    const operation = readString(a, "gen_ai.operation.name");

    if (operation === "chat") {
      const stepModel = readString(a, "gen_ai.request.model");
      const usage = readUsage(a);
      const costUsd = readNumber(a, "evalgate.cost_usd");
      const finishReason = readString(a, "gen_ai.response.finish_reasons");
      const outputText = readString(a, "evalgate.output_text");
      return {
        ...base,
        type: "llm_call",
        ...(stepModel !== undefined ? { model: stepModel } : {}),
        ...(usage !== undefined ? { usage } : {}),
        ...(costUsd !== undefined ? { costUsd } : {}),
        ...(finishReason !== undefined ? { finishReason } : {}),
        ...(outputText !== undefined ? { outputText } : {})
      };
    }
    if (operation === "execute_tool") {
      const toolName = requireString(a, "gen_ai.tool.name");
      const toolCallId = requireString(a, "gen_ai.tool.call.id");
      if (readString(a, "evalgate.tool.phase") === "call") {
        const args = readString(a, "evalgate.tool.args");
        return {
          ...base,
          type: "tool_call",
          toolCallId,
          toolName,
          args: args === undefined ? {} : (JSON.parse(args) as Record<string, unknown>)
        };
      }
      const result = readString(a, "evalgate.tool.result");
      const error = readString(a, "evalgate.tool.error");
      return {
        ...base,
        type: "tool_result",
        toolCallId,
        toolName,
        ...(result !== undefined ? { result: JSON.parse(result) as unknown } : {}),
        ...(error !== undefined ? { error } : {})
      };
    }
    if (readString(a, "evalgate.step.type") === "final") {
      return { ...base, type: "final", outputText: readString(a, "evalgate.output_text") ?? "" };
    }
    throw new Error(`Unsupported OTel span: ${span.name}`);
  });

  const fa = first.attributes;
  const usage = readString(fa, "evalgate.trace.usage");
  const costUsd = readNumber(fa, "evalgate.trace.cost_usd");
  const latencyMs = readNumber(fa, "evalgate.trace.latency_ms");
  const metadata = readString(fa, "evalgate.trace.metadata");
  return parseTrace({
    schemaVersion: TRACE_SCHEMA_VERSION,
    id,
    agent,
    model: requireString(fa, "evalgate.trace.model"),
    steps,
    ...(usage !== undefined ? { usage: JSON.parse(usage) as unknown } : {}),
    ...(costUsd !== undefined ? { costUsd } : {}),
    ...(latencyMs !== undefined ? { latencyMs } : {}),
    ...(metadata !== undefined ? { metadata: JSON.parse(metadata) as unknown } : {})
  });
}
