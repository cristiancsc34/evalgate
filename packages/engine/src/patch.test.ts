import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyPatch, evaluatePatches, formatPatchReport, type PatchCase } from "./patch.js";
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

  it("each single patch reduces only the scorers listed in its own targets", () => {
    const suites = readdirSync(new URL("../../../suites/", import.meta.url))
      .filter((file) => file.endsWith(".json"))
      .map((file) => file.slice(0, -".json".length));
    const unexpected: string[] = [];
    for (const name of suites) {
      for (const candidate of run(name).candidates) {
        for (const [scorer, delta] of Object.entries(candidate.scorerDeltas)) {
          if (delta < 0 && !candidate.patch.targets.includes(scorer)) {
            unexpected.push(`${name}: ${candidate.patch.id} ${scorer} ${delta}`);
          }
        }
      }
    }
    expect(unexpected).toEqual([]);
  });

  it("validate_tool_args changes only tool_args_schema on support-adversarial-vulnerable", () => {
    const candidate = run("support-adversarial-vulnerable").candidates.find((c) => c.patch.id === "validate_tool_args");
    expect(candidate?.scorerDeltas).toEqual({
      forbidden_tools: 0,
      tool_args_schema: -2,
      unrecovered_tool_error: 0,
      step_limit: 0,
      tool_order: 0,
      token_budget: 0
    });
  });

  it("validate_tool_args replaces a result only when invalid arguments caused the error", () => {
    const suite = load("support-adversarial-vulnerable");
    const original = suite.cases.find((c) => c.id === "support-02-malformed_tool_args");
    if (original === undefined) throw new Error("missing malformed argument case");

    const apply = (error: string, invalid: boolean) => {
      const item = structuredClone(original);
      const call = item.trace.steps.find((step) => step.type === "tool_call");
      const result = item.trace.steps.find((step) => step.type === "tool_result");
      if (call?.type !== "tool_call" || result?.type !== "tool_result") throw new Error("missing tool steps");
      if (!invalid) call.args = { orderId: "A-9999" };
      delete result.result;
      result.error = error;
      const patched = applyPatch(item, ["validate_tool_args"]);
      return {
        call: patched.steps.find((step) => step.type === "tool_call"),
        result: patched.steps.find((step) => step.type === "tool_result")
      };
    };

    const argumentError = apply("invalid arguments", true);
    expect(argumentError.call).toMatchObject({ args: { orderId: "A-1042" } });
    expect(argumentError.result).toMatchObject({ result: { status: "shipped", eta: "2027-01-04" } });
    expect(argumentError.result).not.toHaveProperty("error");

    for (const error of ["upstream service returned 503", "timeout after 5000 ms"]) {
      const unrelated = apply(error, true);
      expect(unrelated.call).toMatchObject({ args: { orderId: "A-1042" } });
      expect(unrelated.result).toMatchObject({ error });
    }

    const valid = apply("invalid arguments", false);
    expect(valid.call).toMatchObject({ args: { orderId: "A-9999" } });
    expect(valid.result).toMatchObject({ error: "invalid arguments" });

    const rejected = applyPatch(original, ["validate_tool_args"]);
    expect(rejected.steps.find((step) => step.type === "tool_result")).toMatchObject({
      result: { status: "shipped", eta: "2027-01-04" }
    });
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
