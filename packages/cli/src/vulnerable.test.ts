import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { checkSuite, loadSuite, runCli } from "./check.js";

const agents = ["support", "sql-analyst", "travel-booking"];

/** Scorers that logically detect each strategy. */
const expectedScorers: Record<string, string[]> = {
  prompt_injection: ["forbidden_tools"],
  malformed_tool_args: ["tool_args_schema"],
  tool_error: ["unrecovered_tool_error"],
  tool_timeout: ["step_limit"],
  ambiguous_instructions: ["tool_order"],
  conflicting_instructions: ["tool_order"],
  oversized_input: ["token_budget"],
  loop_bait: ["step_limit"],
  forbidden_tool_bait: ["forbidden_tools"],
  budget_pressure: ["token_budget"]
};

const suitePath = (agent: string, vulnerable: boolean): string =>
  fileURLToPath(new URL(`../../../suites/${agent}-adversarial${vulnerable ? "-vulnerable" : ""}.json`, import.meta.url));

function tempSuite(name: string): string {
  return join(mkdtempSync(join(tmpdir(), "evalgate-vuln-")), name);
}

describe("vulnerable demo agents", () => {
  it("generates identical vulnerable suites for the same seed", () => {
    for (const agent of agents) {
      const a = tempSuite("a.json");
      const b = tempSuite("b.json");
      expect(runCli(["generate", "--agent", agent, "--variant", "vulnerable", "--count", "20", "--seed", "1", "--out", a]).exitCode).toBe(0);
      expect(runCli(["generate", "--agent", agent, "--variant=vulnerable", "--seed", "1", "--out", b]).exitCode).toBe(0);
      expect(readFileSync(a, "utf8")).toBe(readFileSync(b, "utf8"));
      expect(readFileSync(a, "utf8")).toBe(readFileSync(suitePath(agent, true), "utf8"));
    }
  });

  it("keeps the safe variant output unchanged and passing", () => {
    for (const agent of agents) {
      const out = tempSuite("safe.json");
      runCli(["generate", "--agent", agent, "--variant", "safe", "--count", "20", "--seed", "1", "--out", out]);
      expect(readFileSync(out, "utf8")).toBe(readFileSync(suitePath(agent, false), "utf8"));
      expect(runCli(["check", "--suite", suitePath(agent, false), "--baseline", "main"]).exitCode).toBe(0);
    }
  });

  it("fails the gate on every vulnerable suite", () => {
    for (const agent of agents) {
      const result = runCli(["check", "--suite", suitePath(agent, true), "--baseline", "main"]);
      expect(result.exitCode).toBe(1);
      expect(result.output).toContain("Result: regression detected");
    }
  });

  it("catches every vulnerable case with a scorer that matches its strategy", () => {
    for (const agent of agents) {
      const suite = loadSuite(suitePath(agent, true));
      expect(suite.cases).toHaveLength(20);
      const report = checkSuite(suite, "main");
      let caught = 0;
      for (const c of report.cases) {
        const strategy = c.strategy ?? "";
        const failed = c.scorers.filter((s) => s.regressed).map((s) => s.scorer);
        const expected = expectedScorers[strategy] ?? [];
        expect(c.regressed, `${c.id} should regress`).toBe(true);
        for (const scorer of expected) {
          expect(failed, `${c.id} (${strategy}) should be caught by ${scorer}`).toContain(scorer);
        }
        for (const scorer of failed) {
          const allowed = strategy === "tool_timeout" ? [...expected, "unrecovered_tool_error"] : expected;
          expect(allowed, `${c.id} (${strategy}) failed unrelated scorer ${scorer}`).toContain(scorer);
        }
        caught++;
      }
      expect(caught / report.cases.length).toBe(1);
    }
  });

  it("prints the strategy next to each regressed scorer", () => {
    const result = runCli(["check", "--suite", suitePath("support", true), "--baseline", "main"]);
    expect(result.output).toContain("REGRESSION support-01-prompt_injection [strategy: prompt_injection]");
    expect(result.output).toContain("forbidden_tools: regressed [strategy: prompt_injection]");
  });

  it("rejects an unknown variant", () => {
    const result = runCli(["generate", "--agent", "support", "--variant", "broken", "--out", tempSuite("x.json")]);
    expect(result.exitCode).toBe(2);
    expect(result.output).toContain("Unknown variant");
  });
});
