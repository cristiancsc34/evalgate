import { generateText, jsonSchema, stepCountIs, streamText, tool } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { safeParseTrace } from "@evalgate/engine";
import { describe, expect, it } from "vitest";
import { finalizeTrace, withEvalGate } from "./with-eval-gate.js";

const usage = {
  inputTokens: { total: 12, noCache: 12, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 5, text: 5, reasoning: undefined }
};

const lookupOrder = tool({
  inputSchema: jsonSchema<{ orderId: string }>({
    type: "object",
    properties: { orderId: { type: "string" } },
    required: ["orderId"]
  }),
  execute: async ({ orderId }) => ({ orderId, status: "shipped" })
});

function toolThenAnswerModel(): MockLanguageModelV4 {
  return new MockLanguageModelV4({
    provider: "mock",
    modelId: "mock-support-model",
    doGenerate: [
      {
        content: [
          { type: "tool-call", toolCallId: "call-1", toolName: "lookup_order", input: JSON.stringify({ orderId: "A-1042" }) }
        ],
        finishReason: { unified: "tool-calls", raw: "tool_calls" },
        usage,
        warnings: []
      },
      {
        content: [{ type: "text", text: "Order A-1042 has shipped." }],
        finishReason: { unified: "stop", raw: "stop" },
        usage,
        warnings: []
      }
    ]
  });
}

describe("withEvalGate", () => {
  it("records llm calls, tool calls, and tool results from a multi-step run", async () => {
    const recorder = withEvalGate(toolThenAnswerModel(), { agent: "support-agent", traceId: "trace-sdk-1" });
    const result = await generateText({
      model: recorder.model,
      prompt: "Where is order A-1042?",
      tools: { lookup_order: lookupOrder },
      stopWhen: stepCountIs(3)
    });
    expect(result.text).toBe("Order A-1042 has shipped.");

    const trace = finalizeTrace(recorder, result.text);
    expect(safeParseTrace(trace).success).toBe(true);
    expect(trace.id).toBe("trace-sdk-1");
    expect(trace.model).toBe("mock-support-model");
    expect(trace.steps.map((step) => step.type)).toEqual(["llm_call", "tool_call", "tool_result", "llm_call", "final"]);

    const toolCall = trace.steps[1];
    expect(toolCall).toMatchObject({ type: "tool_call", toolName: "lookup_order", args: { orderId: "A-1042" } });
    expect(trace.steps[2]).toMatchObject({
      type: "tool_result",
      toolCallId: "call-1",
      result: { orderId: "A-1042", status: "shipped" }
    });
    expect(trace.steps[3]).toMatchObject({ type: "llm_call", finishReason: "stop", outputText: "Order A-1042 has shipped." });
    expect(trace.usage).toEqual({ inputTokens: 24, outputTokens: 10 });
  });

  it("records a tool error reported back to the model", async () => {
    const failing = tool({
      inputSchema: jsonSchema<{ orderId: string }>({ type: "object", properties: { orderId: { type: "string" } } }),
      execute: async (): Promise<{ status: string }> => {
        throw new Error("order service unavailable");
      }
    });
    const recorder = withEvalGate(toolThenAnswerModel(), { agent: "support-agent" });
    await generateText({
      model: recorder.model,
      prompt: "Where is order A-1042?",
      tools: { lookup_order: failing },
      stopWhen: stepCountIs(3)
    });
    const toolResult = recorder.getTrace().steps.find((step) => step.type === "tool_result");
    expect(toolResult?.type).toBe("tool_result");
    if (toolResult?.type === "tool_result") {
      expect(toolResult.error).toContain("order service unavailable");
    }
  });

  it("serializes the trace as JSON that validates against the contract", async () => {
    const recorder = withEvalGate(toolThenAnswerModel(), { agent: "support-agent", traceId: "trace-sdk-json" });
    await generateText({
      model: recorder.model,
      prompt: "Where is order A-1042?",
      tools: { lookup_order: lookupOrder },
      stopWhen: stepCountIs(3)
    });
    const parsed: unknown = JSON.parse(recorder.toJSON());
    expect(safeParseTrace(parsed).success).toBe(true);
  });

  it("records streamed model calls", async () => {
    const model = new MockLanguageModelV4({
      provider: "mock",
      modelId: "mock-support-model",
      doStream: {
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({ type: "stream-start", warnings: [] });
            controller.enqueue({ type: "text-start", id: "t1" });
            controller.enqueue({ type: "text-delta", id: "t1", delta: "Hello" });
            controller.enqueue({ type: "text-delta", id: "t1", delta: " there" });
            controller.enqueue({ type: "text-end", id: "t1" });
            controller.enqueue({ type: "finish", finishReason: { unified: "stop", raw: "stop" }, usage });
            controller.close();
          }
        })
      }
    });
    const recorder = withEvalGate(model, { agent: "support-agent" });
    const result = streamText({ model: recorder.model, prompt: "Hi" });
    expect(await result.text).toBe("Hello there");
    const llm = recorder.getTrace().steps[0];
    expect(llm).toMatchObject({ type: "llm_call", outputText: "Hello there", finishReason: "stop" });
  });

  it("starts a fresh trace after reset", async () => {
    const recorder = withEvalGate(toolThenAnswerModel(), { agent: "support-agent", traceId: "before" });
    await generateText({ model: recorder.model, prompt: "Where is order A-1042?", tools: { lookup_order: lookupOrder }, stopWhen: stepCountIs(3) });
    expect(recorder.getTrace().steps.length).toBeGreaterThan(0);
    recorder.reset("after");
    expect(recorder.getTrace()).toMatchObject({ id: "after", steps: [] });
  });
});
