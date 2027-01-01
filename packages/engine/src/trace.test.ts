import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  TRACE_SCHEMA_VERSION,
  otelSpansToTrace,
  parseTrace,
  safeParseTrace,
  traceJsonSchema,
  traceToOtelSpans
} from "./trace.js";

function loadFixture(name: string): unknown {
  return JSON.parse(readFileSync(new URL(`../fixtures/${name}`, import.meta.url), "utf8")) as unknown;
}

const fixture = loadFixture("support-order-status.json");

describe("AgentTrace contract", () => {
  it("accepts the support fixture and keeps every step type", () => {
    const trace = parseTrace(fixture);
    expect(trace.schemaVersion).toBe(TRACE_SCHEMA_VERSION);
    expect(trace.steps.map((step) => step.type)).toEqual([
      "llm_call",
      "tool_call",
      "tool_result",
      "llm_call",
      "final"
    ]);
  });

  it("rejects an unknown schema version", () => {
    const result = safeParseTrace({ ...(fixture as object), schemaVersion: "0.9" });
    expect(result.success).toBe(false);
  });

  it("rejects a tool_call without a tool name and reports the path", () => {
    const broken = structuredClone(fixture) as { steps: Record<string, unknown>[] };
    delete broken.steps[1]?.toolName;
    const result = safeParseTrace(broken);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.issues.map((issue) => issue.path)).toContain("steps.1.toolName");
    }
  });

  it("rejects unknown fields and negative token counts", () => {
    expect(safeParseTrace({ ...(fixture as object), extra: true }).success).toBe(false);
    const negative = structuredClone(fixture) as { steps: { usage?: { inputTokens?: number } }[] };
    const usage = negative.steps[0]?.usage;
    if (usage) usage.inputTokens = -1;
    expect(safeParseTrace(negative).success).toBe(false);
  });

  it("rejects steps whose index does not match their position", () => {
    const broken = structuredClone(fixture) as { steps: { index: number }[] };
    const step = broken.steps[2];
    if (step) step.index = 7;
    const result = safeParseTrace(broken);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.issues[0]?.message).toContain("Expected step index 2");
    }
  });

  it("throws a descriptive error from parseTrace", () => {
    expect(() => parseTrace({ schemaVersion: "1.0" })).toThrow(/Invalid AgentTrace/);
  });

  it("exports a JSON Schema that requires the core trace fields", () => {
    const schema = traceJsonSchema();
    expect(schema.type).toBe("object");
    expect(schema.required).toEqual(expect.arrayContaining(["schemaVersion", "id", "agent", "model", "steps"]));
  });
});

describe("OpenTelemetry GenAI mapping", () => {
  it("maps model, usage, agent, and tool attributes to GenAI keys", () => {
    const spans = traceToOtelSpans(parseTrace(fixture));
    expect(spans[0]?.attributes).toMatchObject({
      "gen_ai.operation.name": "chat",
      "gen_ai.agent.name": "support-agent",
      "gen_ai.usage.input_tokens": 120,
      "gen_ai.usage.output_tokens": 18
    });
    expect(spans[0]?.attributes["gen_ai.request.model"]).toBeUndefined();
    expect(spans[3]?.attributes["gen_ai.request.model"]).toBe("mock-support-model");
    expect(spans[1]?.attributes).toMatchObject({
      "gen_ai.operation.name": "execute_tool",
      "gen_ai.tool.name": "lookup_order",
      "gen_ai.tool.call.id": "call-1"
    });
  });

  it("round trips the fixture through OTel spans without losing fields", () => {
    const trace = parseTrace(fixture);
    expect(otelSpansToTrace(traceToOtelSpans(trace))).toEqual(trace);
  });
});
