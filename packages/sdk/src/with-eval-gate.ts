import { wrapLanguageModel, type LanguageModel, type LanguageModelMiddleware } from "ai";
import {
  TRACE_SCHEMA_VERSION,
  parseTrace,
  type AgentTrace,
  type Step,
  type TokenUsage
} from "@evalgate/engine";

export interface EvalGateOptions {
  /** Name of the agent being traced. */
  agent: string;
  /** Trace id. Defaults to a random UUID. */
  traceId?: string;
  /** Model name recorded on the trace. Defaults to the wrapped model id. */
  model?: string;
  /** Called whenever the trace changes, for example to persist it. */
  onUpdate?: (trace: AgentTrace) => void;
  /** Clock in milliseconds, injectable for tests. */
  now?: () => number;
}

export interface EvalGateRecorder {
  /** The wrapped model. Pass it to generateText or streamText. */
  model: LanguageModel;
  /** Snapshot of the trace recorded so far. */
  getTrace(): AgentTrace;
  /** Trace serialized as pretty printed JSON. */
  toJSON(): string;
  /** Clears recorded steps and starts a new trace. */
  reset(traceId?: string): void;
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
type StepInput = DistributiveOmit<Step, "index">;

interface ToolResultOutput {
  type?: string;
  value?: unknown;
}

function parseToolInput(input: unknown): Record<string, unknown> {
  if (typeof input === "string") {
    try {
      const parsed: unknown = JSON.parse(input);
      return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : { value: parsed };
    } catch {
      return { raw: input };
    }
  }
  if (input !== null && typeof input === "object" && !Array.isArray(input)) {
    return input as Record<string, unknown>;
  }
  return input === undefined ? {} : { value: input };
}

function readUsage(usage: {
  inputTokens?: { total?: number | undefined } | undefined;
  outputTokens?: { total?: number | undefined } | undefined;
} | undefined): TokenUsage | undefined {
  const inputTokens = usage?.inputTokens?.total;
  const outputTokens = usage?.outputTokens?.total;
  if (inputTokens === undefined && outputTokens === undefined) {
    return undefined;
  }
  return {
    ...(inputTokens !== undefined ? { inputTokens } : {}),
    ...(outputTokens !== undefined ? { outputTokens } : {})
  };
}

/**
 * Wraps an AI SDK language model with middleware that records every model
 * call, tool call, and tool result into an AgentTrace.
 */
export function withEvalGate(model: LanguageModel, options: EvalGateOptions): EvalGateRecorder {
  const now = options.now ?? Date.now;
  const modelId = options.model ?? (typeof model === "string" ? model : model.modelId);
  let traceId = options.traceId ?? crypto.randomUUID();
  let steps: StepInput[] = [];
  const seenToolResults = new Set<string>();

  const build = (): AgentTrace => {
    const usage: TokenUsage = { inputTokens: 0, outputTokens: 0 };
    let latencyMs = 0;
    for (const step of steps) {
      if (step.type === "llm_call" && step.usage !== undefined) {
        usage.inputTokens = (usage.inputTokens ?? 0) + (step.usage.inputTokens ?? 0);
        usage.outputTokens = (usage.outputTokens ?? 0) + (step.usage.outputTokens ?? 0);
      }
      latencyMs += step.latencyMs ?? 0;
    }
    return parseTrace({
      schemaVersion: TRACE_SCHEMA_VERSION,
      id: traceId,
      agent: options.agent,
      model: modelId,
      steps: steps.map((step, index) => ({ ...step, index })),
      usage,
      latencyMs
    });
  };

  const push = (step: StepInput): void => {
    steps.push(step);
    options.onUpdate?.(build());
  };

  const captureToolResults = (prompt: unknown): void => {
    if (!Array.isArray(prompt)) return;
    for (const message of prompt as { role?: string; content?: unknown }[]) {
      if (message.role !== "tool" || !Array.isArray(message.content)) continue;
      for (const part of message.content as {
        type?: string;
        toolCallId?: string;
        toolName?: string;
        output?: ToolResultOutput;
      }[]) {
        if (part.type !== "tool-result" || part.toolCallId === undefined || seenToolResults.has(part.toolCallId)) {
          continue;
        }
        seenToolResults.add(part.toolCallId);
        const output = part.output;
        const isError = output?.type === "error-text" || output?.type === "error-json";
        push({
          type: "tool_result",
          toolCallId: part.toolCallId,
          toolName: part.toolName ?? "unknown",
          ...(isError
            ? { error: typeof output?.value === "string" ? output.value : JSON.stringify(output?.value) }
            : output?.value !== undefined
              ? { result: output.value }
              : {})
        });
      }
    }
  };

  const captureGeneration = (
    startedAt: number,
    content: readonly { type: string; [key: string]: unknown }[],
    finishReason: string | undefined,
    usage: TokenUsage | undefined,
    model: string
  ): void => {
    const outputText = content
      .filter((part) => part.type === "text")
      .map((part) => String(part.text ?? ""))
      .join("");
    push({
      type: "llm_call",
      model,
      startedAt,
      latencyMs: Math.max(0, now() - startedAt),
      ...(usage !== undefined ? { usage } : {}),
      ...(finishReason !== undefined ? { finishReason } : {}),
      ...(outputText.length > 0 ? { outputText } : {})
    });
    for (const part of content) {
      if (part.type === "tool-call") {
        push({
          type: "tool_call",
          toolCallId: String(part.toolCallId),
          toolName: String(part.toolName),
          args: parseToolInput(part.input)
        });
      }
    }
  };

  const middleware: LanguageModelMiddleware = {
    specificationVersion: "v4",
    wrapGenerate: async ({ doGenerate, params, model: inner }) => {
      captureToolResults(params.prompt);
      const startedAt = now();
      const generated = await doGenerate();
      captureGeneration(
        startedAt,
        generated.content as readonly { type: string; [key: string]: unknown }[],
        generated.finishReason.unified,
        readUsage(generated.usage),
        inner.modelId
      );
      return generated;
    },
    wrapStream: async ({ doStream, params, model: inner }) => {
      captureToolResults(params.prompt);
      const startedAt = now();
      const streamed = await doStream();
      const content: { type: string; [key: string]: unknown }[] = [];
      let finishReason: string | undefined;
      let usage: TokenUsage | undefined;
      const transform = new TransformStream({

          transform(chunk: { type: string; [key: string]: unknown }, controller) {
            if (chunk.type === "text-delta") {
              const last = content[content.length - 1];
              if (last?.type === "text") {
                last.text = String(last.text ?? "") + String(chunk.delta ?? "");
              } else {
                content.push({ type: "text", text: String(chunk.delta ?? "") });
              }
            } else if (chunk.type === "tool-call") {
              content.push(chunk);
            } else if (chunk.type === "finish") {
              const reason = chunk.finishReason as { unified?: string } | undefined;
              finishReason = reason?.unified;
              usage = readUsage(chunk.usage as Parameters<typeof readUsage>[0]);
            }
            controller.enqueue(chunk as typeof chunk & never);
          },
          flush() {
            captureGeneration(startedAt, content, finishReason, usage, inner.modelId);
          }
        });
      const stream = streamed.stream.pipeThrough(
        transform as unknown as ReadableWritablePair<typeof streamed.stream extends ReadableStream<infer P> ? P : never, typeof streamed.stream extends ReadableStream<infer P> ? P : never>
      );
      return { ...streamed, stream };
    }
  };

  const wrapped = wrapLanguageModel({ model: model as Parameters<typeof wrapLanguageModel>[0]["model"], middleware });

  return {
    model: wrapped,
    getTrace: build,
    toJSON: () => JSON.stringify(build(), null, 2),
    reset(nextId?: string) {
      steps = [];
      seenToolResults.clear();
      traceId = nextId ?? crypto.randomUUID();
    }
  };
}

/** Appends a final step with the agent's answer and returns the completed trace. */
export function finalizeTrace(recorder: EvalGateRecorder, outputText: string): AgentTrace {
  const trace = recorder.getTrace();
  return parseTrace({
    ...trace,
    steps: [...trace.steps, { index: trace.steps.length, type: "final", outputText }]
  });
}
