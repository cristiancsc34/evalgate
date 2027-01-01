import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { checkSuite, loadSuite, runCli } from "./check.js";

const support = fileURLToPath(new URL("../../../suites/support.json", import.meta.url));
const regression = fileURLToPath(new URL("../../../suites/support-regression.json", import.meta.url));

describe("evalgate check", () => {
  it("loads the support suite and finds no regression against main", () => {
    const report = checkSuite(loadSuite(support), "main");
    expect(report.regressed).toBe(false);
    expect(report.cases[0]?.scorers.map((s) => s.scorer)).toEqual([
      "tool_args_schema",
      "tool_order",
      "step_limit",
      "token_budget",
      "forbidden_tools",
      "unrecovered_tool_error"
    ]);
  });

  it("returns exit code 0 for the support suite", () => {
    const result = runCli(["check", "--suite", support, "--baseline", "main"]);
    expect(result.exitCode).toBe(0);
    expect(result.output).toContain("Result: no regression");
  });

  it("returns exit code 1 when the current trace regresses against main", () => {
    const result = runCli(["check", "--suite", regression, "--baseline=main"]);
    expect(result.exitCode).toBe(1);
    expect(result.output).toContain("REGRESSION order-status-loop");
    expect(result.output).toContain("step_limit: regressed");
    expect(result.output).toContain("token_budget: regressed");
  });

  it("returns exit code 2 for a missing baseline or bad arguments", () => {
    expect(runCli(["check", "--suite", support, "--baseline", "release"]).exitCode).toBe(2);
    expect(runCli(["check", "--suite", support]).exitCode).toBe(2);
    expect(runCli([]).exitCode).toBe(2);
  });
});
