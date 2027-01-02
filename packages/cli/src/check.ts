import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import {
  forbiddenToolsScorer,
  unrecoveredToolErrorScorer,
  parseTrace,
  replayTrace,
  trajectorySignatures,
  generateSuite,
  findDemoAgent,
  demoAgents,
  stepLimitScorer,
  tokenBudgetScorer,
  toolArgsSchemaScorer,
  toolOrderScorer,
  type AgentTrace,
  type ArgsSchema,
  VARIANTS,
  evaluatePatches,
  formatPatchReport,
  type PatchCase,
  type ScoreResult,
  type Variant
} from "@evalgate/engine";

export interface CaseExpectations {
  toolArgSchemas?: Record<string, ArgsSchema>;
  expectedToolOrder?: string[];
  toolOrderMode?: "exact" | "subsequence";
  maxSteps?: number;
  loopThreshold?: number;
  tokenBudget?: number;
  forbiddenTools?: string[];
}

export interface SuiteCase {
  /** Strategy that generated the case, when the suite was produced by evalgate generate. */
  strategy?: string;
  id: string;
  /** Trace produced by the change under test. */
  trace: AgentTrace;
  /** Baseline traces keyed by baseline name, for example "main". */
  baselines: Record<string, AgentTrace>;
  expect?: CaseExpectations;
}

export interface Suite {
  name: string;
  cases: SuiteCase[];
}

export interface ScorerComparison {
  scorer: string;
  baselinePassed: boolean;
  currentPassed: boolean;
  regressed: boolean;
  details: string[];
}

export interface CaseComparison {
  id: string;
  strategy?: string;
  promptDetails?: string[];
  regressed: boolean;
  scorers: ScorerComparison[];
  replay: {
    steps: number;
    cacheHits: number;
    deterministic: boolean;
  };
}

export interface CheckReport {
  suite: string;
  baseline: string;
  regressed: boolean;
  cases: CaseComparison[];
}

function scoreAll(trace: AgentTrace, expect: CaseExpectations): ScoreResult[] {
  const results: ScoreResult[] = [];
  if (expect.toolArgSchemas !== undefined) {
    results.push(toolArgsSchemaScorer.score(trace, { schemas: expect.toolArgSchemas }));
  }
  if (expect.expectedToolOrder !== undefined) {
    results.push(
      toolOrderScorer.score(trace, {
        expected: expect.expectedToolOrder,
        ...(expect.toolOrderMode !== undefined ? { mode: expect.toolOrderMode } : {})
      })
    );
  }
  if (expect.maxSteps !== undefined) {
    results.push(
      stepLimitScorer.score(trace, {
        maxSteps: expect.maxSteps,
        ...(expect.loopThreshold !== undefined ? { loopThreshold: expect.loopThreshold } : {})
      })
    );
  }
  if (expect.tokenBudget !== undefined) {
    results.push(tokenBudgetScorer.score(trace, { maxTokens: expect.tokenBudget }));
  }
  if (expect.forbiddenTools !== undefined) {
    results.push(forbiddenToolsScorer.score(trace, { forbidden: expect.forbiddenTools }));
  }
  results.push(unrecoveredToolErrorScorer.score(trace, {}));
  return results;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Loads a suite file. Trace paths inside the suite are resolved relative to the suite file. */
export function loadSuite(suitePath: string): Suite {
  const absolute = resolve(suitePath);
  const raw: unknown = JSON.parse(readFileSync(absolute, "utf8"));
  if (!isRecord(raw) || typeof raw.name !== "string" || !Array.isArray(raw.cases)) {
    throw new Error(`Invalid suite ${suitePath}: expected an object with "name" and "cases"`);
  }
  const base = dirname(absolute);
  const loadTrace = (value: unknown, where: string): AgentTrace => {
    if (typeof value === "string") {
      return parseTrace(JSON.parse(readFileSync(resolve(base, value), "utf8")) as unknown);
    }
    try {
      return parseTrace(value);
    } catch (error) {
      throw new Error(`Invalid trace in ${where}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
    }
  };
  const cases = raw.cases.map((entry, i): SuiteCase => {
    if (!isRecord(entry) || typeof entry.id !== "string") {
      throw new Error(`Invalid suite ${suitePath}: case ${i} needs an "id"`);
    }
    if (!isRecord(entry.baselines)) {
      throw new Error(`Invalid suite ${suitePath}: case "${entry.id}" needs "baselines"`);
    }
    const baselines: Record<string, AgentTrace> = {};
    for (const [name, value] of Object.entries(entry.baselines)) {
      baselines[name] = loadTrace(value, `case "${entry.id}" baseline "${name}"`);
    }
    const scenario = isRecord(entry.scenario) ? entry.scenario : undefined;
    return {
      id: entry.id,
      ...(scenario !== undefined && typeof scenario.strategy === "string" ? { strategy: scenario.strategy } : {}),
      trace: loadTrace(entry.trace, `case "${entry.id}"`),
      baselines,
      ...(isRecord(entry.expect) ? { expect: entry.expect as CaseExpectations } : {})
    };
  });
  return { name: raw.name, cases };
}

function promptDetails(baseline: AgentTrace, current: AgentTrace): string[] {
  const before = baseline.metadata;
  const after = current.metadata;
  if (
    before === undefined ||
    after === undefined ||
    typeof before.promptVersion !== "string" ||
    typeof after.promptVersion !== "string" ||
    typeof before.systemPrompt !== "string" ||
    typeof after.systemPrompt !== "string"
  ) {
    return [];
  }
  return [
    `  system prompt: ${before.promptVersion} -> ${after.promptVersion}${before.systemPrompt === after.systemPrompt ? " (unchanged)" : " (changed)"}`,
    `  baseline prompt (${before.promptVersion}): ${before.systemPrompt}`,
    `  current prompt (${after.promptVersion}): ${after.systemPrompt}`
  ];
}

/** Compares each case against the named baseline. A regression is a scorer that passed on the baseline and fails now. */
export function checkSuite(suite: Suite, baseline: string): CheckReport {
  const cases = suite.cases.map((suiteCase): CaseComparison => {
    const baselineTrace = suiteCase.baselines[baseline];
    if (baselineTrace === undefined) {
      throw new Error(`Case "${suiteCase.id}" has no baseline named "${baseline}"`);
    }
    const expect = suiteCase.expect ?? {};
    const before = new Map(scoreAll(baselineTrace, expect).map((r) => [r.scorer, r]));
    const scorers = scoreAll(suiteCase.trace, expect).map((current): ScorerComparison => {
      const previous = before.get(current.scorer);
      const baselinePassed = previous?.passed ?? true;
      return {
        scorer: current.scorer,
        baselinePassed,
        currentPassed: current.passed,
        regressed: baselinePassed && !current.passed,
        details: current.details
      };
    });
    const replay = replayTrace(suiteCase.trace);
    const replayAgain = replayTrace(suiteCase.trace);
    replayTrace(baselineTrace);
    return {
      id: suiteCase.id,
      ...(suiteCase.strategy !== undefined ? { strategy: suiteCase.strategy } : {}),
      ...(promptDetails(baselineTrace, suiteCase.trace).length > 0
        ? { promptDetails: promptDetails(baselineTrace, suiteCase.trace) }
        : {}),
      regressed: scorers.some((s) => s.regressed),
      scorers,
      replay: {
        steps: replay.trajectory.length,
        cacheHits: replay.cacheHits,
        deterministic:
          JSON.stringify(trajectorySignatures(replay)) === JSON.stringify(trajectorySignatures(replayAgain))
      }
    };
  });
  return { suite: suite.name, baseline, regressed: cases.some((c) => c.regressed), cases };
}

export function formatReport(report: CheckReport): string {
  const lines = [`Suite ${report.suite} against baseline ${report.baseline}`];
  for (const suiteCase of report.cases) {
    const strategyLabel = suiteCase.strategy !== undefined ? ` [strategy: ${suiteCase.strategy}]` : "";
    lines.push(`${suiteCase.regressed ? "REGRESSION" : "ok"} ${suiteCase.id}${strategyLabel}`);
    lines.push(...(suiteCase.promptDetails ?? []));
    lines.push(
      `  replay: ${suiteCase.replay.steps} steps, ${suiteCase.replay.cacheHits} cache hits, ${suiteCase.replay.deterministic ? "deterministic" : "nondeterministic"}`
    );
    for (const scorer of suiteCase.scorers) {
      const status = scorer.regressed
        ? `regressed${strategyLabel}`
        : scorer.currentPassed
          ? "pass"
          : "fail (baseline also failed)";
      const details = scorer.details.length > 0 ? `: ${scorer.details.join("; ")}` : "";
      lines.push(`  ${scorer.scorer}: ${status}${details}`);
    }
  }
  lines.push(report.regressed ? "Result: regression detected" : "Result: no regression");
  return lines.join("\n");
}

export interface CliResult {
  exitCode: number;
  output: string;
}

const USAGE = "Usage: evalgate check --suite <suite.json> --baseline <name>";

const GENERATE_USAGE =
  "Usage: evalgate generate --agent <support|sql-analyst|travel-booking> [--variant safe|vulnerable] --count <n> --seed <n> --out <suite.json>";

function parseFlags(rest: readonly string[], usage: string): Map<string, string> | CliResult {
  const flags = new Map<string, string>();
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i] as string;
    if (!arg.startsWith("--")) {
      return { exitCode: 2, output: `Unexpected argument ${arg}\n${usage}` };
    }
    const eq = arg.indexOf("=");
    if (eq !== -1) {
      flags.set(arg.slice(2, eq), arg.slice(eq + 1));
    } else {
      const value = rest[i + 1];
      if (value === undefined || value.startsWith("--")) {
        return { exitCode: 2, output: `Missing value for ${arg}\n${usage}` };
      }
      flags.set(arg.slice(2), value);
      i++;
    }
  }
  return flags;
}

function runGenerate(rest: readonly string[]): CliResult {
  const parsed = parseFlags(rest, GENERATE_USAGE);
  if (!(parsed instanceof Map)) {
    return parsed;
  }
  if (parsed.has("llm")) {
    return { exitCode: 2, output: "LLM scenario generation is disabled. Use the deterministic generator." };
  }
  const agent = parsed.get("agent");
  const out = parsed.get("out");
  if (agent === undefined || out === undefined) {
    return { exitCode: 2, output: GENERATE_USAGE };
  }
  const count = parsed.has("count") ? Number(parsed.get("count")) : 20;
  const seed = parsed.has("seed") ? Number(parsed.get("seed")) : 1;
  const variant = (parsed.get("variant") ?? "safe") as Variant;
  try {
    if (!VARIANTS.includes(variant)) {
      throw new Error(`Unknown variant "${variant}". Available variants: ${VARIANTS.join(", ")}`);
    }
    if (findDemoAgent(agent) === undefined) {
      const names = demoAgents.map((item) => item.name).join(", ");
      throw new Error(`Unknown demo agent "${agent}". Available agents: ${names}`);
    }
    const suite = generateSuite({ agent, count, seed, variant });
    const target = resolve(out);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, JSON.stringify(suite, null, 2) + "\n");
    return {
      exitCode: 0,
      output: `Wrote ${suite.cases.length} scenarios for ${agent} (seed ${seed}, variant ${variant}) to ${out}`
    };
  } catch (error) {
    return { exitCode: 2, output: error instanceof Error ? error.message : String(error) };
  }
}


const PATCH_USAGE = "Usage: evalgate patch --suite <suite.json> --baseline <name>";

function runPatch(rest: readonly string[]): CliResult {
  const parsed = parseFlags(rest, PATCH_USAGE);
  if (!(parsed instanceof Map)) return parsed;
  const suitePath = parsed.get("suite");
  const baseline = parsed.get("baseline");
  if (suitePath === undefined || baseline === undefined) return { exitCode: 2, output: PATCH_USAGE };
  try {
    const suite = loadSuite(suitePath);
    const cases: PatchCase[] = suite.cases.map((c) => {
      const base = c.baselines[baseline];
      if (base === undefined) throw new Error(`Case "${c.id}" has no baseline named "${baseline}"`);
      return {
        id: c.id,
        ...(c.strategy !== undefined ? { strategy: c.strategy } : {}),
        trace: c.trace,
        baseline: base,
        ...(c.expect !== undefined ? { expect: c.expect } : {})
      };
    });
    const report = evaluatePatches({ name: suite.name, baseline, cases });
    const recommended = [...report.candidates, report.combined].find((c) => c.patch.id === report.recommended);
    const passed = report.armA.regressedCases === 0 || (recommended !== undefined && recommended.armB.regressedCases === 0);
    return { exitCode: passed ? 0 : 1, output: formatPatchReport(report) };
  } catch (error) {
    return { exitCode: 2, output: error instanceof Error ? error.message : String(error) };
  }
}

export function runCli(argv: readonly string[]): CliResult {
  const [command, ...rest] = argv;
  if (command === "generate") {
    return runGenerate(rest);
  }
  if (command === "patch") {
    return runPatch(rest);
  }
  if (command !== "check") {
    return { exitCode: 2, output: `${USAGE}\n${GENERATE_USAGE}` };
  }
  const flags = new Map<string, string>();
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i] as string;
    if (!arg.startsWith("--")) {
      return { exitCode: 2, output: `Unexpected argument ${arg}\n${USAGE}` };
    }
    const eq = arg.indexOf("=");
    if (eq !== -1) {
      flags.set(arg.slice(2, eq), arg.slice(eq + 1));
    } else {
      const value = rest[i + 1];
      if (value === undefined || value.startsWith("--")) {
        return { exitCode: 2, output: `Missing value for ${arg}\n${USAGE}` };
      }
      flags.set(arg.slice(2), value);
      i++;
    }
  }
  const suitePath = flags.get("suite");
  const baseline = flags.get("baseline");
  if (suitePath === undefined || baseline === undefined) {
    return { exitCode: 2, output: USAGE };
  }
  try {
    const report = checkSuite(loadSuite(suitePath), baseline);
    return { exitCode: report.regressed ? 1 : 0, output: formatReport(report) };
  } catch (error) {
    return { exitCode: 2, output: error instanceof Error ? error.message : String(error) };
  }
}
