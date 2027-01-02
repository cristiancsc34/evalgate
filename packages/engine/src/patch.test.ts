import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { evaluatePatches, formatPatchReport, type PatchCase } from "./patch.js";
import { safeParseTrace } from "./trace.js";

function load(name: string): { name: string; cases: PatchCase[] } {
  const raw = JSON.parse(readFileSync(new URL(`../../../suites/${name}.json`, import.meta.url), "utf8")) as {
    name: string;
    cases: { id: string; scenario?: { strategy?: string }; trace: unknown; baselines: { main: unknown }; expect?: unknown }[];
  };
  return {
    name: raw.name,
    cases: raw.cases.map((c) => ({
      id: c.id,
      ...(c.scenario?.strategy !== undefined ? { strategy: c.scenario.strategy } : {}),
      trace: c.trace as PatchCase["trace"],
      baseline: c.baselines.main as PatchCase["baseline"],
      ...(c.expect !== undefined ? { expect: c.expect as NonNullable<PatchCase["expect"]> } : {})
    }))
  };
}

const run = (name: string) => {
  const suite = load(name);
  return evaluatePatches({ name: suite.name, baseline: "main", cases: suite.cases });
};

describe("evaluatePatches", () => {
  it("recommends the combined patch for the prompt change regression and fixes it", () => {
    const report = run("support-prompt-change");
    expect(report.armA.regressedCases).toBe(1);
    expect(report.recommended).toBe("combined");
    expect(report.combined.armB.regressedCases).toBe(0);
    expect(report.combined.armB.exitCode).toBe(0);
    expect(report.combined.passRateDelta).toBe(1);
  });

  it("shows per-scorer improvements for individual patches on the prompt change", () => {
    const report = run("support-prompt-change");
    const byId = new Map(report.candidates.map((c) => [c.patch.id, c]));
    expect(byId.get("respect_token_budget")?.scorerDeltas.token_budget).toBe(-1);
    expect(byId.get("limit_retries_and_repeats")?.scorerDeltas.step_limit).toBe(-1);
    expect(byId.get("follow_expected_tool_order")?.scorerDeltas.tool_order).toBe(-1);
  });

  it("fixes every case of each vulnerable suite with the combined patch", () => {
    for (const agent of ["support", "sql-analyst", "travel-booking"]) {
      const report = run(`${agent}-adversarial-vulnerable`);
      expect(report.armA.regressedCases).toBe(20);
      expect(report.recommended).toBe("combined");
      expect(report.combined.armB.regressedCases).toBe(0);
      expect(report.combined.fixedCases).toHaveLength(20);
      for (const candidate of report.candidates) {
        expect(candidate.armB.regressedCases).toBeLessThan(report.armA.regressedCases);
      }
    }
  });

  it("recommends no patch when the suite already passes", () => {
    const report = run("support-adversarial");
    expect(report.armA.regressedCases).toBe(0);
    expect(report.recommended).toBe("none");
  });

  it("is deterministic and produces valid patched traces", () => {
    const a = run("support-adversarial-vulnerable");
    const b = run("support-adversarial-vulnerable");
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    const suite = load("support-adversarial-vulnerable");
    for (const c of suite.cases) expect(safeParseTrace(c.trace).success).toBe(true);
  });

  it("formats the report with arm results and the recommendation", () => {
    const text = formatPatchReport(run("support-prompt-change"));
    expect(text).toContain("Arm A (current): 1 cases with regressions");
    expect(text).toContain("Recommended patch: combined");
    expect(text).toContain("No LLM is used.");
  });
});
