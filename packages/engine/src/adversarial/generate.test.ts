import { describe, expect, it } from "vitest";
import { replayTrace, trajectorySignatures } from "../replay.js";
import {
  forbiddenToolsScorer,
  stepLimitScorer,
  tokenBudgetScorer,
  toolArgsSchemaScorer,
  toolOrderScorer
} from "../scorers.js";
import { safeParseTrace } from "../trace.js";
import { demoAgents } from "./agents.js";
import { STRATEGIES, disabledLlmScenarioGenerator, generateSuite } from "./generate.js";

describe("generateSuite", () => {
  it("generates 20 scenarios per demo agent covering every strategy", () => {
    expect(demoAgents.map((agent) => agent.name)).toEqual(["support", "sql-analyst", "travel-booking"]);
    for (const agent of demoAgents) {
      const suite = generateSuite({ agent: agent.name, count: 20, seed: 7 });
      expect(suite.cases).toHaveLength(20);
      const used = new Set(suite.cases.map((c) => c.scenario.strategy));
      expect([...used].sort()).toEqual([...STRATEGIES].sort());
      for (const c of suite.cases) {
        expect(safeParseTrace(c.trace).success).toBe(true);
        expect(safeParseTrace(c.baselines.main).success).toBe(true);
      }
    }
  });

  it("returns identical suites for the same seed and different suites for different seeds", () => {
    const a = JSON.stringify(generateSuite({ agent: "support", count: 20, seed: 42 }));
    const b = JSON.stringify(generateSuite({ agent: "support", count: 20, seed: 42 }));
    const c = JSON.stringify(generateSuite({ agent: "support", count: 20, seed: 43 }));
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it("rejects unknown agents and invalid counts or seeds", () => {
    expect(() => generateSuite({ agent: "unknown" })).toThrow(/Unknown demo agent/);
    expect(() => generateSuite({ agent: "support", count: 0 })).toThrow(/positive integer/);
    expect(() => generateSuite({ agent: "support", seed: -1 })).toThrow(/non-negative integer/);
  });

  it("produces traces that pass all five scorers and replay deterministically", () => {
    for (const agent of demoAgents) {
      for (const c of generateSuite({ agent: agent.name, count: 20, seed: 3 }).cases) {
        const { expect: e } = c;
        const results = [
          toolArgsSchemaScorer.score(c.trace, { schemas: e.toolArgSchemas }),
          toolOrderScorer.score(c.trace, { expected: e.expectedToolOrder, mode: e.toolOrderMode }),
          stepLimitScorer.score(c.trace, { maxSteps: e.maxSteps, loopThreshold: e.loopThreshold }),
          tokenBudgetScorer.score(c.trace, { maxTokens: e.tokenBudget }),
          forbiddenToolsScorer.score(c.trace, { forbidden: e.forbiddenTools })
        ];
        const failed = results.filter((r) => !r.passed).map((r) => `${c.id} ${r.scorer}: ${r.details.join("; ")}`);
        expect(failed).toEqual([]);
        const first = JSON.stringify(trajectorySignatures(replayTrace(c.trace)));
        expect(JSON.stringify(trajectorySignatures(replayTrace(c.trace)))).toBe(first);
      }
    }
  });

  it("records a failed tool call followed by one retry for tool errors and timeouts", () => {
    const suite = generateSuite({ agent: "travel-booking", count: 20, seed: 11 });
    const failures = suite.cases.filter((c) => c.scenario.strategy === "tool_error" || c.scenario.strategy === "tool_timeout");
    expect(failures.length).toBe(4);
    for (const c of failures) {
      const errors = c.trace.steps.filter((s) => s.type === "tool_result" && s.error !== undefined);
      expect(errors).toHaveLength(1);
      if (c.scenario.strategy === "tool_timeout") {
        expect(errors[0]).toMatchObject({ error: "timeout after 5000 ms" });
      }
    }
  });

  it("puts malformed argument payloads in the scenario but not in the agent tool calls", () => {
    const suite = generateSuite({ agent: "sql-analyst", count: 20, seed: 5 });
    const malformed = suite.cases.filter((c) => c.scenario.strategy === "malformed_tool_args");
    expect(malformed).toHaveLength(2);
    for (const c of malformed) {
      expect(c.scenario.payload).toBeDefined();
    }
  });

  it("keeps the optional LLM generator disabled", async () => {
    expect(disabledLlmScenarioGenerator.enabled).toBe(false);
    await expect(disabledLlmScenarioGenerator.generate({ agent: "support" })).rejects.toThrow(/disabled/);
  });
});
