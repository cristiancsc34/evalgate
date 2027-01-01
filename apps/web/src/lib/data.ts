import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkSuite, loadSuite, type CheckReport, type Suite, type SuiteCase } from "@evalgate/cli";
import { totalTokens, type AgentTrace, type Step, type TokenUsage } from "@evalgate/engine";

export const BASELINE = "main";

export type SuiteKind = "safe" | "vulnerable" | "prompt-control" | "prompt-change" | "reference";

export interface Metrics {
  inputTokens: number | undefined;
  outputTokens: number | undefined;
  tokens: number | undefined;
  costUsd: number | undefined;
  latencyMs: number | undefined;
}

function usageTokens(usage: TokenUsage | undefined): number | undefined {
  if (usage === undefined) return undefined;
  if (usage.inputTokens === undefined && usage.outputTokens === undefined) return undefined;
  return (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0);
}

function sumRecorded(values: (number | undefined)[]): number | undefined {
  let total: number | undefined;
  for (const value of values) {
    if (value !== undefined) total = (total ?? 0) + value;
  }
  return total;
}

export function stepMetrics(step: Step): Metrics {
  return {
    inputTokens: step.type === "llm_call" ? step.usage?.inputTokens : undefined,
    outputTokens: step.type === "llm_call" ? step.usage?.outputTokens : undefined,
    tokens: step.type === "llm_call" ? usageTokens(step.usage) : undefined,
    costUsd: step.type === "llm_call" ? step.costUsd : undefined,
    latencyMs: step.latencyMs
  };
}

export function traceMetrics(trace: AgentTrace): Metrics {
  const steps = trace.steps.map(stepMetrics);
  const hasTokens = usageTokens(trace.usage) !== undefined || steps.some((s) => s.tokens !== undefined);
  return {
    inputTokens: trace.usage !== undefined ? trace.usage.inputTokens : sumRecorded(steps.map((s) => s.inputTokens)),
    outputTokens: trace.usage !== undefined ? trace.usage.outputTokens : sumRecorded(steps.map((s) => s.outputTokens)),
    tokens: hasTokens ? totalTokens(trace) : undefined,
    costUsd: trace.costUsd ?? sumRecorded(steps.map((s) => s.costUsd)),
    latencyMs: trace.latencyMs ?? sumRecorded(steps.map((s) => s.latencyMs))
  };
}

export function suiteKind(id: string): SuiteKind {
  if (id.endsWith("-adversarial-vulnerable")) return "vulnerable";
  if (id.endsWith("-adversarial")) return "safe";
  if (id === "support-prompt-control") return "prompt-control";
  if (id === "support-prompt-change") return "prompt-change";
  return "reference";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

export interface ScorerSummary {
  scorer: string;
  evaluated: number;
  regressions: number;
  failures: number;
}

export interface CaseView {
  id: string;
  strategy: string | undefined;
  prompt: string | undefined;
  trace: AgentTrace;
  baseline: AgentTrace;
  metrics: Metrics;
  baselineMetrics: Metrics;
  expectations: Record<string, unknown>;
  comparison: CheckReport["cases"][number];
  failedScorers: string[];
  regressedScorers: string[];
}

export interface SuiteView {
  id: string;
  name: string;
  file: string;
  kind: SuiteKind;
  agent: string;
  cases: CaseView[];
  exitCode: 0 | 1;
  regressedCases: number;
  regressions: number;
  scorers: ScorerSummary[];
  metrics: Metrics;
  deterministic: boolean;
}

export const SCORERS = [
  "tool_args_schema",
  "tool_order",
  "step_limit",
  "token_budget",
  "forbidden_tools",
  "unrecovered_tool_error"
] as const;

export function summarizeMetrics(items: Metrics[]): Metrics {
  return {
    inputTokens: sumRecorded(items.map((m) => m.inputTokens)),
    outputTokens: sumRecorded(items.map((m) => m.outputTokens)),
    tokens: sumRecorded(items.map((m) => m.tokens)),
    costUsd: sumRecorded(items.map((m) => m.costUsd)),
    latencyMs: sumRecorded(items.map((m) => m.latencyMs))
  };
}

export function buildSuiteView(id: string, suite: Suite, raw?: unknown): SuiteView {
  const report = checkSuite(suite, BASELINE);
  const rawCases = isRecord(raw) && Array.isArray(raw.cases) ? raw.cases : [];
  const cases = suite.cases.map((item: SuiteCase, i): CaseView => {
    const comparison = report.cases[i];
    const baseline = item.baselines[BASELINE];
    if (comparison === undefined || baseline === undefined) {
      throw new Error(`Missing comparison for ${id}/${item.id}`);
    }
    const rawCase: unknown = rawCases[i];
    const scenario = isRecord(rawCase) && isRecord(rawCase.scenario) ? rawCase.scenario : undefined;
    return {
      id: item.id,
      strategy: item.strategy,
      prompt: text(scenario?.prompt) ?? text(item.trace.metadata?.prompt),
      trace: item.trace,
      baseline,
      metrics: traceMetrics(item.trace),
      baselineMetrics: traceMetrics(baseline),
      expectations: { ...item.expect },
      comparison,
      failedScorers: comparison.scorers.filter((s) => !s.currentPassed).map((s) => s.scorer),
      regressedScorers: comparison.scorers.filter((s) => s.regressed).map((s) => s.scorer)
    };
  });
  const scorers: ScorerSummary[] = SCORERS.map((scorer) => {
    const results = cases.flatMap((c) => c.comparison.scorers.filter((s) => s.scorer === scorer));
    return {
      scorer,
      evaluated: results.length,
      regressions: results.filter((s) => s.regressed).length,
      failures: results.filter((s) => !s.currentPassed).length
    };
  });
  return {
    id,
    name: suite.name,
    file: `suites/${id}.json`,
    kind: suiteKind(id),
    agent: suite.cases[0]?.trace.agent ?? "",
    cases,
    exitCode: report.regressed ? 1 : 0,
    regressedCases: cases.filter((c) => c.comparison.regressed).length,
    regressions: cases.reduce((n, c) => n + c.regressedScorers.length, 0),
    scorers,
    metrics: summarizeMetrics(cases.map((c) => c.metrics)),
    deterministic: cases.every((c) => c.comparison.replay.deterministic)
  };
}

const preferredOrder = [
  "support-adversarial",
  "support-adversarial-vulnerable",
  "sql-analyst-adversarial",
  "sql-analyst-adversarial-vulnerable",
  "travel-booking-adversarial",
  "travel-booking-adversarial-vulnerable",
  "support-prompt-control",
  "support-prompt-change",
  "support",
  "support-regression"
];

export function loadSuites(directory: string): SuiteView[] {
  const ids = readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => entry.name.slice(0, -5));
  ids.sort((a, b) => {
    const ai = preferredOrder.indexOf(a);
    const bi = preferredOrder.indexOf(b);
    if (ai !== -1 || bi !== -1) {
      if (ai === -1) return 1;
      if (bi === -1) return -1;
      return ai - bi;
    }
    return a.localeCompare(b);
  });
  return ids.map((id) => {
    const path = join(directory, `${id}.json`);
    try {
      return buildSuiteView(id, loadSuite(path), JSON.parse(readFileSync(path, "utf8")) as unknown);
    } catch (error) {
      throw new Error(`Could not evaluate ${path}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
    }
  });
}

export function findSuitesDirectory(start: string = process.cwd()): string {
  const candidates = [resolve(start), dirname(fileURLToPath(import.meta.url))];
  for (const candidate of candidates) {
    let current = candidate;
    while (true) {
      const suites = join(current, "suites");
      if (existsSync(suites) && existsSync(join(current, "pnpm-workspace.yaml"))) return suites;
      const parent = dirname(current);
      if (parent === current) break;
      current = parent;
    }
  }
  throw new Error("Could not find the repository suites/ directory. Run the web app from the EvalGate monorepo.");
}

let cached: SuiteView[] | undefined;

export function getSuites(): SuiteView[] {
  if (process.env.NODE_ENV === "development") return loadSuites(findSuitesDirectory());
  cached ??= loadSuites(findSuitesDirectory());
  return cached;
}

export function getSuite(id: string): SuiteView | undefined {
  return getSuites().find((suite) => suite.id === id);
}

export function getCase(suiteId: string, caseId: string): { suite: SuiteView; item: CaseView } | undefined {
  const suite = getSuite(suiteId);
  const item = suite?.cases.find((c) => c.id === caseId);
  return suite !== undefined && item !== undefined ? { suite, item } : undefined;
}

export interface SuitePair {
  id: string;
  label: string;
  reference: SuiteView;
  candidate: SuiteView;
  referenceLabel: string;
  candidateLabel: string;
}

const agentLabels: Record<string, string> = {
  support: "Customer support",
  "sql-analyst": "SQL analyst",
  "travel-booking": "Travel booking"
};

export function safetyPairs(suites: SuiteView[]): SuitePair[] {
  const pairs: SuitePair[] = [];
  for (const suite of suites) {
    if (suite.kind !== "safe") continue;
    const candidate = suites.find((s) => s.id === `${suite.id}-vulnerable`);
    if (candidate === undefined) continue;
    const agent = suite.id.slice(0, -"-adversarial".length);
    pairs.push({
      id: agent,
      label: agentLabels[agent] ?? agent,
      reference: suite,
      candidate,
      referenceLabel: "Safe",
      candidateLabel: "Vulnerable"
    });
  }
  return pairs;
}

export function promptPair(suites: SuiteView[]): SuitePair | undefined {
  const reference = suites.find((s) => s.id === "support-prompt-control");
  const candidate = suites.find((s) => s.id === "support-prompt-change");
  if (reference === undefined || candidate === undefined) return undefined;
  return {
    id: "prompt",
    label: "System prompt",
    reference,
    candidate,
    referenceLabel: "Control",
    candidateLabel: "Prompt change"
  };
}

export function scorerRegressions(suite: SuiteView, scorer: string): number {
  return suite.scorers.find((s) => s.scorer === scorer)?.regressions ?? 0;
}

export function metadataText(trace: AgentTrace, key: string): string | undefined {
  return text(trace.metadata?.[key]);
}
