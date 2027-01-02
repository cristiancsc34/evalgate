import { replayTrace, trajectorySignatures } from "./replay.js";
import {
  forbiddenToolsScorer,
  stepLimitScorer,
  tokenBudgetScorer,
  toolArgsSchemaScorer,
  toolOrderScorer,
  unrecoveredToolErrorScorer,
  type ArgsSchema,
  type ScoreResult
} from "./scorers.js";
import type { AgentTrace } from "./trace.js";

export interface GateExpectations {
  toolArgSchemas?: Record<string, ArgsSchema>;
  expectedToolOrder?: string[];
  toolOrderMode?: "exact" | "subsequence";
  maxSteps?: number;
  loopThreshold?: number;
  tokenBudget?: number;
  forbiddenTools?: string[];
}

export interface GateCase {
  id: string;
  strategy?: string;
  prompt?: string;
  trace: AgentTrace;
  baseline: AgentTrace;
  expect?: GateExpectations;
}

export interface GateSuite {
  name: string;
  baseline: string;
  cases: GateCase[];
}

export interface GateScorerResult {
  scorer: string;
  baselinePassed: boolean;
  currentPassed: boolean;
  regressed: boolean;
  details: string[];
}

export interface GateCaseResult {
  id: string;
  strategy?: string;
  prompt?: string;
  regressed: boolean;
  scorers: GateScorerResult[];
  regressedScorers: string[];
  replay: { steps: number; cacheHits: number; deterministic: boolean };
}

export interface GateResult {
  suite: string;
  baseline: string;
  /** Same meaning as the evalgate check exit code: 0 pass, 1 regression. */
  exitCode: 0 | 1;
  regressedCases: number;
  cases: GateCaseResult[];
}

export function scoreTrace(trace: AgentTrace, expect: GateExpectations): ScoreResult[] {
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

/** Runs the same regression rule as evalgate check on in-memory cases. Browser safe. */
export function runGate(suite: GateSuite): GateResult {
  const cases = suite.cases.map((item): GateCaseResult => {
    const expect = item.expect ?? {};
    const before = new Map(scoreTrace(item.baseline, expect).map((r) => [r.scorer, r]));
    const scorers = scoreTrace(item.trace, expect).map((current): GateScorerResult => {
      const baselinePassed = before.get(current.scorer)?.passed ?? true;
      return {
        scorer: current.scorer,
        baselinePassed,
        currentPassed: current.passed,
        regressed: baselinePassed && !current.passed,
        details: current.details
      };
    });
    const replay = replayTrace(item.trace);
    const again = replayTrace(item.trace);
    return {
      id: item.id,
      ...(item.strategy !== undefined ? { strategy: item.strategy } : {}),
      ...(item.prompt !== undefined ? { prompt: item.prompt } : {}),
      regressed: scorers.some((s) => s.regressed),
      scorers,
      regressedScorers: scorers.filter((s) => s.regressed).map((s) => s.scorer),
      replay: {
        steps: replay.trajectory.length,
        cacheHits: replay.cacheHits,
        deterministic:
          JSON.stringify(trajectorySignatures(replay)) === JSON.stringify(trajectorySignatures(again))
      }
    };
  });
  const regressedCases = cases.filter((c) => c.regressed).length;
  return {
    suite: suite.name,
    baseline: suite.baseline,
    exitCode: regressedCases > 0 ? 1 : 0,
    regressedCases,
    cases
  };
}
