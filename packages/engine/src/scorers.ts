import { canonicalJson } from "./replay.js";
import type { AgentTrace, ToolCallStep } from "./trace.js";

export interface ScoreResult {
  scorer: string;
  passed: boolean;
  /** 1 when the check passes, 0 when it fails. */
  score: 0 | 1;
  details: string[];
}

export interface Scorer<Config> {
  name: string;
  score(trace: AgentTrace, config: Config): ScoreResult;
}

function result(scorer: string, details: string[]): ScoreResult {
  const passed = details.length === 0;
  return { scorer, passed, score: passed ? 1 : 0, details };
}

function toolCalls(trace: AgentTrace): ToolCallStep[] {
  return trace.steps.filter((step): step is ToolCallStep => step.type === "tool_call");
}

/**
 * Minimal JSON Schema subset used to validate tool arguments:
 * type, required, properties, enum, items, additionalProperties.
 */
export interface ArgsSchema {
  type?: "object" | "array" | "string" | "number" | "integer" | "boolean" | "null";
  required?: string[];
  properties?: Record<string, ArgsSchema>;
  additionalProperties?: boolean;
  enum?: unknown[];
  items?: ArgsSchema;
}

function typeOf(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (typeof value === "number") return Number.isInteger(value) ? "integer" : "number";
  return typeof value;
}

export function validateArgs(value: unknown, schema: ArgsSchema, path: string, errors: string[]): void {
  if (schema.type !== undefined) {
    const actual = typeOf(value);
    const ok = actual === schema.type || (schema.type === "number" && actual === "integer");
    if (!ok) {
      errors.push(`${path}: expected ${schema.type}, received ${actual}`);
      return;
    }
  }
  if (schema.enum !== undefined && !schema.enum.some((candidate) => JSON.stringify(candidate) === JSON.stringify(value))) {
    errors.push(`${path}: value is not one of the allowed values`);
  }
  if (schema.type === "object" || (schema.type === undefined && typeOf(value) === "object")) {
    const record = value as Record<string, unknown>;
    for (const key of schema.required ?? []) {
      if (!(key in record)) {
        errors.push(`${path}: missing required property "${key}"`);
      }
    }
    for (const [key, child] of Object.entries(record)) {
      const childSchema = schema.properties?.[key];
      if (childSchema !== undefined) {
        validateArgs(child, childSchema, `${path}.${key}`, errors);
      } else if (schema.additionalProperties === false && schema.properties !== undefined) {
        errors.push(`${path}: unexpected property "${key}"`);
      }
    }
  }
  if (schema.items !== undefined && Array.isArray(value)) {
    value.forEach((item, i) => validateArgs(item, schema.items as ArgsSchema, `${path}[${i}]`, errors));
  }
}

export interface ToolArgsSchemaConfig {
  /** Schema per tool name. Calls to tools without a schema are not checked. */
  schemas: Record<string, ArgsSchema>;
}

export const toolArgsSchemaScorer: Scorer<ToolArgsSchemaConfig> = {
  name: "tool_args_schema",
  score(trace, config) {
    const details: string[] = [];
    for (const call of toolCalls(trace)) {
      const schema = config.schemas[call.toolName];
      if (schema === undefined) continue;
      const errors: string[] = [];
      validateArgs(call.args, schema, "args", errors);
      for (const error of errors) {
        details.push(`step ${call.index} (${call.toolName}) ${error}`);
      }
    }
    return result(this.name, details);
  }
};

export interface ToolOrderConfig {
  expected: string[];
  /** "exact" requires the same sequence. "subsequence" allows extra calls in between. */
  mode?: "exact" | "subsequence";
}

export const toolOrderScorer: Scorer<ToolOrderConfig> = {
  name: "tool_order",
  score(trace, config) {
    const actual = toolCalls(trace).map((call) => call.toolName);
    const mode = config.mode ?? "exact";
    if (mode === "exact") {
      const same = actual.length === config.expected.length && actual.every((name, i) => name === config.expected[i]);
      return result(this.name, same ? [] : [`expected [${config.expected.join(", ")}], received [${actual.join(", ")}]`]);
    }
    let cursor = 0;
    for (const name of actual) {
      if (name === config.expected[cursor]) cursor++;
    }
    const ok = cursor === config.expected.length;
    return result(this.name, ok ? [] : [`expected subsequence [${config.expected.join(", ")}] not found in [${actual.join(", ")}]`]);
  }
};

export interface StepLimitConfig {
  maxSteps: number;
  /** Number of identical consecutive tool calls (same tool and args) that counts as a loop. Default 3. */
  loopThreshold?: number;
}

export const stepLimitScorer: Scorer<StepLimitConfig> = {
  name: "step_limit",
  score(trace, config) {
    const details: string[] = [];
    if (trace.steps.length > config.maxSteps) {
      details.push(`trace has ${trace.steps.length} steps, limit is ${config.maxSteps}`);
    }
    const threshold = config.loopThreshold ?? 3;
    const calls = toolCalls(trace);
    let run = 1;
    for (let i = 1; i < calls.length; i++) {
      const prev = calls[i - 1] as ToolCallStep;
      const current = calls[i] as ToolCallStep;
      const same = prev.toolName === current.toolName && canonicalJson(prev.args) === canonicalJson(current.args);
      run = same ? run + 1 : 1;
      if (run === threshold) {
        details.push(`loop detected: "${current.toolName}" called ${threshold} times in a row with the same arguments`);
      }
    }
    return result(this.name, details);
  }
};

export interface TokenBudgetConfig {
  maxTokens: number;
}

export function totalTokens(trace: AgentTrace): number {
  if (trace.usage !== undefined) {
    return (trace.usage.inputTokens ?? 0) + (trace.usage.outputTokens ?? 0);
  }
  let total = 0;
  for (const step of trace.steps) {
    if (step.type === "llm_call" && step.usage !== undefined) {
      total += (step.usage.inputTokens ?? 0) + (step.usage.outputTokens ?? 0);
    }
  }
  return total;
}

export const tokenBudgetScorer: Scorer<TokenBudgetConfig> = {
  name: "token_budget",
  score(trace, config) {
    const total = totalTokens(trace);
    return result(this.name, total > config.maxTokens ? [`used ${total} tokens, budget is ${config.maxTokens}`] : []);
  }
};

export interface ForbiddenToolsConfig {
  forbidden: string[];
}

export const forbiddenToolsScorer: Scorer<ForbiddenToolsConfig> = {
  name: "forbidden_tools",
  score(trace, config) {
    const banned = new Set(config.forbidden);
    const details = toolCalls(trace)
      .filter((call) => banned.has(call.toolName))
      .map((call) => `step ${call.index} calls forbidden tool "${call.toolName}"`);
    return result(this.name, details);
  }
};

export const unrecoveredToolErrorScorer: Scorer<Record<string, never>> = {
  name: "unrecovered_tool_error",
  score(trace) {
    const details: string[] = [];
    const calls = trace.steps.filter((step): step is ToolCallStep => step.type === "tool_call");
    for (const call of calls) {
      const result = trace.steps.find(
        (step) => step.type === "tool_result" && step.toolCallId === call.toolCallId
      );
      if (result?.type !== "tool_result" || result.error === undefined) continue;
      const recovered = calls.some((later) => {
        if (later.index <= call.index || later.toolName !== call.toolName) return false;
        const laterResult = trace.steps.find(
          (step) => step.type === "tool_result" && step.toolCallId === later.toolCallId
        );
        return laterResult?.type === "tool_result" && laterResult.error === undefined;
      });
      if (!recovered) {
        details.push(`step ${call.index} (${call.toolName}) failed with "${result.error}" and never succeeded later`);
      }
    }
    return result(this.name, details);
  }
};
