import { checkSuite, loadSuite, type CheckReport } from "@evalgate/cli";
import { resolve } from "node:path";

export interface ScorerRegression {
  caseId: string;
  scorer: string;
  details: string[];
}

export interface SuiteOutcome {
  path: string;
  suite: string;
  baseline: string;
  exitCode: 0 | 1 | 2;
  cases: number;
  regressedCases: number;
  regressions: ScorerRegression[];
  error?: string;
}

export interface GateSummary {
  exitCode: 0 | 1 | 2;
  suites: SuiteOutcome[];
  totalCases: number;
  regressions: number;
  /** Percentage of cases without a regression, rounded to one decimal. */
  passRate: number;
}

function regressedCasesOf(report: CheckReport): number {
  return report.cases.filter((c) => c.regressed).length;
}

/** Runs the same check as the evalgate check command on one suite file. Invalid suites give exit code 2. */
export function checkSuiteFile(path: string, baseline: string, workspace: string): SuiteOutcome {
  try {
    const suite = loadSuite(resolve(workspace, path));
    const report = checkSuite(suite, baseline);
    const regressions: ScorerRegression[] = [];
    for (const suiteCase of report.cases) {
      for (const scorer of suiteCase.scorers) {
        if (scorer.regressed) {
          regressions.push({ caseId: suiteCase.id, scorer: scorer.scorer, details: scorer.details });
        }
      }
    }
    return {
      path,
      suite: report.suite,
      baseline,
      exitCode: report.regressed ? 1 : 0,
      cases: report.cases.length,
      regressedCases: regressedCasesOf(report),
      regressions
    };
  } catch (error) {
    return {
      path,
      suite: path,
      baseline,
      exitCode: 2,
      cases: 0,
      regressedCases: 0,
      regressions: [],
      error: error instanceof Error ? error.message : String(error)
    };
  }
}

export function summarize(suites: SuiteOutcome[]): GateSummary {
  const exitCode = suites.some((s) => s.exitCode === 2) ? 2 : suites.some((s) => s.exitCode === 1) ? 1 : 0;
  const totalCases = suites.reduce((sum, s) => sum + s.cases, 0);
  const regressions = suites.reduce((sum, s) => sum + s.regressedCases, 0);
  const passRate = totalCases === 0 ? 0 : Math.round(((totalCases - regressions) / totalCases) * 1000) / 10;
  return { exitCode, suites, totalCases, regressions, passRate };
}

export function runSuites(paths: readonly string[], baseline: string, workspace: string): GateSummary {
  return summarize(paths.map((path) => checkSuiteFile(path, baseline, workspace)));
}
