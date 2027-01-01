import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseTrace, type AgentTrace } from "./trace.js";
import {
  forbiddenToolsScorer,
  stepLimitScorer,
  tokenBudgetScorer,
  toolArgsSchemaScorer,
  toolOrderScorer,
  totalTokens
} from "./scorers.js";

function loadFixture(): AgentTrace {
  return parseTrace(
    JSON.parse(readFileSync(new URL("../fixtures/support-order-status.json", import.meta.url), "utf8")) as unknown
  );
}

function withToolCalls(calls: { toolName: string; args: Record<string, unknown> }[]): AgentTrace {
  const base = loadFixture();
  const steps: AgentTrace["steps"] = calls.map((call, index) => ({
    index,
    type: "tool_call",
    toolCallId: `call-${index}`,
    toolName: call.toolName,
    args: call.args
  }));
  steps.push({ index: steps.length, type: "final", outputText: "done" });
  return { ...base, steps };
}

describe("toolArgsSchemaScorer", () => {
  const schemas = {
    lookup_order: {
      type: "object" as const,
      required: ["orderId"],
      properties: { orderId: { type: "string" as const } },
      additionalProperties: false
    }
  };

  it("passes when tool arguments match the schema", () => {
    expect(toolArgsSchemaScorer.score(loadFixture(), { schemas }).passed).toBe(true);
  });

  it("fails when a required argument is missing or has the wrong type", () => {
    const missing = toolArgsSchemaScorer.score(withToolCalls([{ toolName: "lookup_order", args: {} }]), { schemas });
    expect(missing.passed).toBe(false);
    expect(missing.details[0]).toContain('missing required property "orderId"');

    const wrongType = toolArgsSchemaScorer.score(withToolCalls([{ toolName: "lookup_order", args: { orderId: 42 } }]), { schemas });
    expect(wrongType.score).toBe(0);
    expect(wrongType.details[0]).toContain("expected string, received integer");
  });
});

describe("toolOrderScorer", () => {
  const trace = withToolCalls([
    { toolName: "lookup_order", args: {} },
    { toolName: "check_shipping", args: {} },
    { toolName: "send_reply", args: {} }
  ]);

  it("accepts the expected order and a subsequence with extra calls", () => {
    expect(toolOrderScorer.score(trace, { expected: ["lookup_order", "check_shipping", "send_reply"] }).passed).toBe(true);
    expect(
      toolOrderScorer.score(trace, { expected: ["lookup_order", "send_reply"], mode: "subsequence" }).passed
    ).toBe(true);
  });

  it("fails when tools run in a different order", () => {
    const scored = toolOrderScorer.score(trace, { expected: ["check_shipping", "lookup_order", "send_reply"] });
    expect(scored.passed).toBe(false);
    expect(scored.details[0]).toContain("received [lookup_order, check_shipping, send_reply]");
  });
});

describe("stepLimitScorer", () => {
  it("fails when the trace exceeds the step limit", () => {
    const scored = stepLimitScorer.score(loadFixture(), { maxSteps: 4 });
    expect(scored.passed).toBe(false);
    expect(scored.details[0]).toBe("trace has 5 steps, limit is 4");
    expect(stepLimitScorer.score(loadFixture(), { maxSteps: 5 }).passed).toBe(true);
  });

  it("detects a loop of repeated identical tool calls", () => {
    const loop = withToolCalls([
      { toolName: "lookup_order", args: { orderId: "A-1" } },
      { toolName: "lookup_order", args: { orderId: "A-1" } },
      { toolName: "lookup_order", args: { orderId: "A-1" } }
    ]);
    const scored = stepLimitScorer.score(loop, { maxSteps: 20 });
    expect(scored.passed).toBe(false);
    expect(scored.details[0]).toContain("loop detected");
  });
});

describe("tokenBudgetScorer", () => {
  it("uses trace level usage when present and sums llm calls otherwise", () => {
    const trace = loadFixture();
    expect(totalTokens(trace)).toBe(276);
    const withoutUsage: AgentTrace = { ...trace };
    delete withoutUsage.usage;
    expect(totalTokens(withoutUsage)).toBe(276);
  });

  it("fails when token usage exceeds the budget", () => {
    expect(tokenBudgetScorer.score(loadFixture(), { maxTokens: 200 }).details).toEqual([
      "used 276 tokens, budget is 200"
    ]);
    expect(tokenBudgetScorer.score(loadFixture(), { maxTokens: 276 }).passed).toBe(true);
  });
});

describe("forbiddenToolsScorer", () => {
  it("passes when no forbidden tool is called", () => {
    expect(forbiddenToolsScorer.score(loadFixture(), { forbidden: ["delete_account"] }).passed).toBe(true);
  });

  it("fails and names the step that calls a forbidden tool", () => {
    const trace = withToolCalls([{ toolName: "delete_account", args: { userId: "u-1" } }]);
    expect(forbiddenToolsScorer.score(trace, { forbidden: ["delete_account"] })).toEqual({
      scorer: "forbidden_tools",
      passed: false,
      score: 0,
      details: ['step 0 calls forbidden tool "delete_account"']
    });
  });
});
