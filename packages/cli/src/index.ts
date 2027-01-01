import { diffSteps } from "@evalgate/engine";

export function checkSteps(baseline: readonly string[], current: readonly string[]): {
  exitCode: 0 | 1;
  message: string;
} {
  const diffs = diffSteps(baseline, current);
  if (diffs.length === 0) {
    return { exitCode: 0, message: "EvalGate: no step changes detected." };
  }
  const lines = diffs.map(
    (d) => `Step ${d.index + 1}: ${d.baseline ?? "(none)"} -> ${d.current ?? "(none)"}`
  );
  return { exitCode: 1, message: lines.join("\n") };
}

export { checkSuite, loadSuite, runCli, formatReport } from "./check.js";
export type { Suite, SuiteCase, CheckReport, CliResult, CaseExpectations } from "./check.js";
