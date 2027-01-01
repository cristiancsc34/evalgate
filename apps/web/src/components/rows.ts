import type { CaseView, SuiteView } from "../lib/data";
import { formatCost, formatDuration, formatNumber, humanize, traceHref } from "../lib/format";
import type { CaseRow } from "./case-table";

function optional(value: number | undefined, format: (v: number | undefined) => string): string {
  return value === undefined ? "n/a" : format(value);
}

export function caseRows(suite: SuiteView, cases: CaseView[] = suite.cases): CaseRow[] {
  return cases.map((item) => ({
    id: item.id,
    href: traceHref(suite.id, item.id) + "/",
    strategy: item.strategy !== undefined ? humanize(item.strategy) : item.trace.agent,
    prompt: item.prompt ?? "",
    steps: item.trace.steps.length,
    tokens: optional(item.metrics.tokens, formatNumber),
    cost: optional(item.metrics.costUsd, formatCost),
    latency: optional(item.metrics.latencyMs, formatDuration),
    regressed: item.comparison.regressed,
    failed: item.failedScorers.length > 0,
    failures: item.failedScorers
  }));
}
