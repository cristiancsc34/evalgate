import {
  STRATEGIES,
  demoAgents,
  generateSuite,
  runGate,
  type AgentTrace,
  type GateResult,
  type GeneratedSuite,
  type Strategy,
  type Variant
} from "@evalgate/engine";

export interface GenerateRequest {
  agent: string;
  strategy: Strategy | "all";
  seed: number;
  count: number;
  variant: Variant;
}

export interface GeneratedCaseView {
  id: string;
  strategy: Strategy;
  prompt: string;
  trace: AgentTrace;
  baseline: AgentTrace;
  regressed: boolean;
  regressedScorers: string[];
  scorers: GateResult["cases"][number]["scorers"];
}

export interface GenerateOutcome {
  suite: GeneratedSuite;
  gate: GateResult;
  cases: GeneratedCaseView[];
  /** Cases hidden by the strategy filter. */
  filteredOut: number;
}

export const AGENT_NAMES = demoAgents.map((agent) => agent.name);
export const STRATEGY_NAMES: readonly Strategy[] = STRATEGIES;

export const DEFAULT_REQUEST: GenerateRequest = {
  agent: "support",
  strategy: "all",
  seed: 1,
  count: 20,
  variant: "vulnerable"
};

/** Generates scenarios with the engine and runs the gate, entirely in the browser. */
export function generateAndCheck(request: GenerateRequest): GenerateOutcome {
  const suite = generateSuite({
    agent: request.agent,
    count: request.count,
    seed: request.seed,
    variant: request.variant
  });
  const gate = runGate({
    name: suite.name,
    baseline: "main",
    cases: suite.cases.map((c) => ({
      id: c.id,
      strategy: c.scenario.strategy,
      prompt: c.scenario.prompt,
      trace: c.trace,
      baseline: c.baselines.main,
      expect: c.expect
    }))
  });
  const all = suite.cases.map((c, i): GeneratedCaseView => {
    const result = gate.cases[i];
    if (result === undefined) throw new Error(`Missing gate result for ${c.id}`);
    return {
      id: c.id,
      strategy: c.scenario.strategy,
      prompt: c.scenario.prompt,
      trace: c.trace,
      baseline: c.baselines.main,
      regressed: result.regressed,
      regressedScorers: result.regressedScorers,
      scorers: result.scorers
    };
  });
  const cases = request.strategy === "all" ? all : all.filter((c) => c.strategy === request.strategy);
  return { suite, gate, cases, filteredOut: all.length - cases.length };
}
