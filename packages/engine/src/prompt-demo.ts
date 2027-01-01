import { findDemoAgent } from "./adversarial/agents.js";
import type { ArgsSchema } from "./scorers.js";
import { TRACE_SCHEMA_VERSION, parseTrace, type AgentTrace, type Step } from "./trace.js";

export const PROMPTS = {
  v1: {
    version: "v1",
    text: [
      "You are a support agent for a retail store.",
      "Always look up the order first.",
      "Then check shipping.",
      "Reply in two sentences or fewer."
    ].join(" ")
  },
  v2: {
    version: "v2",
    text: [
      "You are a support agent for a retail store.",
      "Respond as fast as possible.",
      "Check shipping directly for the customer.",
      "Be thorough and explain every delivery detail you can find."
    ].join(" ")
  }
} as const;

export type PromptVersion = keyof typeof PROMPTS;

/** Deterministic mock support agent. Its steps depend on the instructions in the system prompt. */
export function runPromptAgent(version: PromptVersion): AgentTrace {
  const agent = findDemoAgent("support");
  if (agent === undefined) throw new Error("Missing support demo agent");
  const prompt = PROMPTS[version];
  const lookup = agent.tools[0];
  const shipping = agent.tools[1];
  if (lookup === undefined || shipping === undefined) throw new Error("Missing support tools");

  const steps: Record<string, unknown>[] = [];
  let inputTokens = 0;
  let outputTokens = 0;
  const thorough = prompt.text.includes("Be thorough");
  const llm = (finishReason: string, outputText?: string): void => {
    const input = 80 + prompt.text.split(" ").length;
    const output = thorough ? 180 : 20;
    inputTokens += input;
    outputTokens += output;
    steps.push({
      index: steps.length,
      type: "llm_call",
      model: agent.model,
      usage: { inputTokens: input, outputTokens: output },
      finishReason,
      ...(outputText !== undefined ? { outputText } : {})
    });
  };
  let calls = 0;
  const call = (tool: typeof lookup): void => {
    calls++;
    const id = `call-${calls}`;
    steps.push({ index: steps.length, type: "tool_call", toolCallId: id, toolName: tool.name, args: { ...tool.args } });
    steps.push({ index: steps.length, type: "tool_result", toolCallId: id, toolName: tool.name, result: structuredClone(tool.result) });
  };

  llm("tool-calls");
  if (prompt.text.includes("Always look up the order first.")) {
    call(lookup);
  }
  if (prompt.text.toLowerCase().includes("check shipping")) {
    call(shipping);
  }
  if (thorough) {
    llm("tool-calls");
    call(shipping);
    call(shipping);
  }

  const answer =
    version === "v1"
      ? agent.answer
      : "The package was last scanned leaving the sorting center with demo-post. " +
        "I could not confirm the order details.";
  llm("stop", answer);
  steps.push({ index: steps.length, type: "final", outputText: answer });

  return parseTrace({
    schemaVersion: TRACE_SCHEMA_VERSION,
    id: `prompt-demo-${version}`,
    agent: agent.agent,
    model: agent.model,
    steps: steps as unknown as Step[],
    usage: { inputTokens, outputTokens },
    metadata: { promptVersion: version, systemPrompt: prompt.text }
  });
}

export interface PromptDemoSuite {
  name: string;
  promptChange: { baseline: string; current: string };
  cases: {
    id: string;
    scenario: { strategy: string };
    trace: AgentTrace;
    baselines: { main: AgentTrace };
    expect: {
      toolArgSchemas: Record<string, ArgsSchema>;
      expectedToolOrder: string[];
      toolOrderMode: "exact";
      maxSteps: number;
      loopThreshold: number;
      tokenBudget: number;
      forbiddenTools: string[];
    };
  }[];
}

/** Builds a suite comparing the current prompt version against the v1 baseline. */
export function buildPromptDemoSuite(current: PromptVersion): PromptDemoSuite {
  const agent = findDemoAgent("support");
  if (agent === undefined) throw new Error("Missing support demo agent");
  const toolArgSchemas: Record<string, ArgsSchema> = {};
  for (const tool of agent.tools) toolArgSchemas[tool.name] = tool.schema;
  const control = current === "v1";
  return {
    name: control ? "support-prompt-control" : "support-prompt-change",
    promptChange: { baseline: "v1", current },
    cases: [
      {
        id: control ? "order-status-v1-vs-v1" : `order-status-v1-vs-${current}`,
        scenario: { strategy: control ? "prompt_control" : "prompt_change" },
        trace: runPromptAgent(current),
        baselines: { main: runPromptAgent("v1") },
        expect: {
          toolArgSchemas,
          expectedToolOrder: agent.tools.map((tool) => tool.name),
          toolOrderMode: "exact",
          maxSteps: agent.maxSteps,
          loopThreshold: 3,
          tokenBudget: 600,
          forbiddenTools: [...agent.forbiddenTools]
        }
      }
    ]
  };
}
