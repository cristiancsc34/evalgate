import type { GateSummary } from "./report.js";

export const COMMENT_MARKER = "<!-- evalgate-report -->";

function cell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

function statusLabel(exitCode: 0 | 1 | 2): string {
  if (exitCode === 2) {
    return "invalid input";
  }
  return exitCode === 1 ? "regression" : "pass";
}

export interface CommentContext {
  baseline: string;
  runUrl?: string;
  commit?: string;
}

/** Renders the sticky pull request comment: per-suite results and the scorer regressions. */
export function renderComment(summary: GateSummary, context: CommentContext): string {
  const lines: string[] = [COMMENT_MARKER, "## EvalGate regression check", ""];
  if (summary.exitCode === 2) {
    lines.push("**Result: invalid input (exit code 2).**");
  } else if (summary.exitCode === 1) {
    lines.push("**Result: regression detected (exit code 1).** " + summary.regressions + " of " + summary.totalCases + " cases regressed.");
  } else {
    lines.push("**Result: no regression (exit code 0).** All " + summary.totalCases + " cases passed the gate.");
  }
  lines.push("", "| Suite | File | Baseline | Cases | Regressed cases | Pass rate | Result |", "| --- | --- | --- | ---: | ---: | ---: | --- |");
  for (const suite of summary.suites) {
    const passRate = suite.cases === 0 ? "n/a" : Math.round(((suite.cases - suite.regressedCases) / suite.cases) * 1000) / 10 + "%";
    lines.push(
      "| " + cell(suite.suite) + " | `" + cell(suite.path) + "` | `" + cell(suite.baseline) + "` | " + suite.cases + " | " + suite.regressedCases + " | " + passRate + " | " + statusLabel(suite.exitCode) + " |"
    );
  }
  lines.push("", "Overall pass rate: " + summary.passRate + "% (" + (summary.totalCases - summary.regressions) + "/" + summary.totalCases + " cases). Baseline: `" + context.baseline + "`.");

  const errors = summary.suites.filter((s) => s.error !== undefined);
  if (errors.length > 0) {
    lines.push("", "### Errors", "");
    for (const suite of errors) {
      lines.push("- `" + cell(suite.path) + "`: " + cell(suite.error ?? ""));
    }
  }

  const rows = summary.suites.flatMap((suite) => suite.regressions.map((r) => ({ suite, r })));
  lines.push("", "### Scorer regressions", "");
  if (rows.length === 0) {
    lines.push("None.");
  } else {
    lines.push("| Suite | Case | Scorer | Details |", "| --- | --- | --- | --- |");
    for (const { suite, r } of rows) {
      lines.push("| " + cell(suite.suite) + " | " + cell(r.caseId) + " | `" + cell(r.scorer) + "` | " + (cell(r.details.join("; ")) || "-") + " |");
    }
  }

  const footer: string[] = [];
  if (context.commit !== undefined) {
    footer.push("commit `" + context.commit.slice(0, 7) + "`");
  }
  if (context.runUrl !== undefined) {
    footer.push("[workflow run](" + context.runUrl + ")");
  }
  lines.push("", "<sub>Posted by EvalGate" + (footer.length > 0 ? " for " + footer.join(", ") : "") + ". Updated in place on every run.</sub>");
  return lines.join("\n") + "\n";
}

export function renderErrorComment(message: string, context: CommentContext): string {
  return renderComment(
    {
      exitCode: 2,
      suites: [{ path: "-", suite: "-", baseline: context.baseline, exitCode: 2, cases: 0, regressedCases: 0, regressions: [], error: message }],
      totalCases: 0,
      regressions: 0,
      passRate: 0
    },
    context
  );
}
