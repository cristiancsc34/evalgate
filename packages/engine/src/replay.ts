import { createHash } from "node:crypto";
import type { AgentTrace, Step } from "./trace.js";

export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

/** Serializes a value with object keys sorted, so equal arguments hash equally. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "null";
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, v]) => `${JSON.stringify(key)}:${canonicalJson(v)}`);
  return `{${entries.join(",")}}`;
}

/** Cache key for a tool invocation: sha256 of the tool name and its canonical arguments. */
export function toolCacheKey(toolName: string, args: unknown): string {
  return createHash("sha256").update(canonicalJson({ tool: toolName, args })).digest("hex");
}

export interface CachedToolResult {
  toolName: string;
  result?: unknown;
  error?: string;
}

export type ToolCacheMissPolicy = "error" | "record";

export class ToolCacheMissError extends Error {
  readonly toolName: string;
  readonly key: string;

  constructor(toolName: string, key: string) {
    super(`No recorded result for tool "${toolName}" (cache key ${key.slice(0, 12)})`);
    this.name = "ToolCacheMissError";
    this.toolName = toolName;
    this.key = key;
  }
}

/** Recorded tool results keyed by hash of (tool name, arguments). */
export class ToolResultCache {
  private readonly entries = new Map<string, CachedToolResult[]>();

  /** Records results from a trace by pairing each tool_call with its tool_result. */
  static fromTrace(trace: AgentTrace): ToolResultCache {
    const cache = new ToolResultCache();
    const pending = new Map<string, { toolName: string; args: Record<string, unknown> }>();
    for (const step of trace.steps) {
      if (step.type === "tool_call") {
        pending.set(step.toolCallId, { toolName: step.toolName, args: step.args });
      } else if (step.type === "tool_result") {
        const call = pending.get(step.toolCallId);
        const toolName = call?.toolName ?? step.toolName;
        const args = call?.args ?? {};
        cache.record(toolName, args, {
          toolName,
          ...(step.result !== undefined ? { result: step.result } : {}),
          ...(step.error !== undefined ? { error: step.error } : {})
        });
        pending.delete(step.toolCallId);
      }
    }
    return cache;
  }

  record(toolName: string, args: unknown, value: CachedToolResult): void {
    const key = toolCacheKey(toolName, args);
    const queue = this.entries.get(key) ?? [];
    queue.push(value);
    this.entries.set(key, queue);
  }

  lookup(toolName: string, args: unknown): CachedToolResult | undefined {
    return this.entries.get(toolCacheKey(toolName, args))?.[0];
  }

  get size(): number {
    let total = 0;
    for (const queue of this.entries.values()) {
      total += queue.length;
    }
    return total;
  }
}

export interface TrajectoryEvent {
  index: number;
  type: Step["type"];
  /** Stable description of what happened at this step. */
  signature: string;
  source: "recorded" | "cache";
}

export interface ReplayResult {
  traceId: string;
  trajectory: TrajectoryEvent[];
  cacheHits: number;
  cacheMisses: number;
}

export interface ReplayOptions {
  cache?: ToolResultCache;
  onMiss?: ToolCacheMissPolicy;
}

function llmSignature(step: Extract<Step, { type: "llm_call" }>, fallbackModel: string): string {
  const model = step.model ?? fallbackModel;
  const text = step.outputText ?? "";
  return `llm_call ${model} ${step.finishReason ?? ""} ${text}`.trimEnd();
}

/**
 * Replays a recorded trace without calling any model or tool.
 * Tool results are served from the cache keyed by (tool, args), so replaying
 * the same trace always produces the same trajectory.
 */
export function replayTrace(trace: AgentTrace, options: ReplayOptions = {}): ReplayResult {
  const cache = options.cache ?? ToolResultCache.fromTrace(trace);
  const onMiss = options.onMiss ?? "error";
  const calls = new Map<string, { toolName: string; args: Record<string, unknown> }>();
  const trajectory: TrajectoryEvent[] = [];
  let cacheHits = 0;
  let cacheMisses = 0;

  for (const step of trace.steps) {
    switch (step.type) {
      case "llm_call":
        trajectory.push({
          index: step.index,
          type: step.type,
          signature: llmSignature(step, trace.model),
          source: "recorded"
        });
        break;
      case "tool_call":
        calls.set(step.toolCallId, { toolName: step.toolName, args: step.args });
        trajectory.push({
          index: step.index,
          type: step.type,
          signature: `tool_call ${step.toolName} ${canonicalJson(step.args)}`,
          source: "recorded"
        });
        break;
      case "tool_result": {
        const call = calls.get(step.toolCallId);
        const toolName = call?.toolName ?? step.toolName;
        const args = call?.args ?? {};
        const cached = cache.lookup(toolName, args);
        let source: TrajectoryEvent["source"] = "cache";
        let outcome: CachedToolResult;
        if (cached !== undefined) {
          cacheHits++;
          outcome = cached;
        } else {
          cacheMisses++;
          if (onMiss === "error") {
            throw new ToolCacheMissError(toolName, toolCacheKey(toolName, args));
          }
          source = "recorded";
          outcome = {
            toolName,
            ...(step.result !== undefined ? { result: step.result } : {}),
            ...(step.error !== undefined ? { error: step.error } : {})
          };
        }
        const detail = outcome.error !== undefined ? `error ${outcome.error}` : canonicalJson(outcome.result);
        trajectory.push({
          index: step.index,
          type: step.type,
          signature: `tool_result ${toolName} ${detail}`,
          source
        });
        break;
      }
      case "final":
        trajectory.push({
          index: step.index,
          type: step.type,
          signature: `final ${step.outputText}`,
          source: "recorded"
        });
        break;
    }
  }

  return { traceId: trace.id, trajectory, cacheHits, cacheMisses };
}

/** Returns the trajectory signatures, useful for comparing two replays. */
export function trajectorySignatures(result: ReplayResult): string[] {
  return result.trajectory.map((event) => event.signature);
}
