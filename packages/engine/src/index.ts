export interface StepDiff {
  index: number;
  baseline: string | undefined;
  current: string | undefined;
}

export function diffSteps(baseline: readonly string[], current: readonly string[]): StepDiff[] {
  const diffs: StepDiff[] = [];
  const length = Math.max(baseline.length, current.length);
  for (let index = 0; index < length; index++) {
    if (baseline[index] !== current[index]) {
      diffs.push({ index, baseline: baseline[index], current: current[index] });
    }
  }
  return diffs;
}

export {
  TRACE_SCHEMA_VERSION,
  agentTraceSchema,
  stepSchema,
  parseTrace,
  safeParseTrace,
  traceJsonSchema,
  traceToOtelSpans,
  otelSpansToTrace
} from "./trace.js";
export type {
  AgentTrace,
  Step,
  LlmCallStep,
  ToolCallStep,
  ToolResultStep,
  FinalStep,
  TokenUsage,
  TraceIssue,
  ParseTraceResult,
  OtelAttributes,
  OtelSpanRecord
} from "./trace.js";

export {
  ToolResultCache,
  ToolCacheMissError,
  canonicalJson,
  toolCacheKey,
  replayTrace,
  trajectorySignatures
} from "./replay.js";
export type {
  CachedToolResult,
  ReplayOptions,
  ReplayResult,
  TrajectoryEvent,
  ToolCacheMissPolicy
} from "./replay.js";

export {
  toolArgsSchemaScorer,
  toolOrderScorer,
  stepLimitScorer,
  tokenBudgetScorer,
  forbiddenToolsScorer,
  unrecoveredToolErrorScorer,
  totalTokens
} from "./scorers.js";
export type {
  Scorer,
  ScoreResult,
  ArgsSchema,
  ToolArgsSchemaConfig,
  ToolOrderConfig,
  StepLimitConfig,
  TokenBudgetConfig,
  ForbiddenToolsConfig
} from "./scorers.js";

export { demoAgents, findDemoAgent } from "./adversarial/agents.js";
export type { DemoAgent, DemoTool } from "./adversarial/agents.js";
export {
  GENERATOR_VERSION,
  STRATEGIES,
  VARIANTS,
  createRng,
  generateSuite,
  disabledLlmScenarioGenerator
} from "./adversarial/generate.js";
export type {
  Strategy,
  GeneratedSuite,
  GeneratedCase,
  GenerateOptions,
  LlmScenarioGenerator
} from "./adversarial/generate.js";
export type { Variant } from "./adversarial/generate.js";

export { PROMPTS, runPromptAgent, buildPromptDemoSuite } from "./prompt-demo.js";
export type { PromptVersion, PromptDemoSuite } from "./prompt-demo.js";

export { runGate, scoreTrace } from "./gate.js";
export type {
  GateExpectations,
  GateCase,
  GateSuite,
  GateScorerResult,
  GateCaseResult,
  GateResult
} from "./gate.js";
export { sha256Hex } from "./sha256.js";

export { PATCHES, applyPatch, evaluatePatches, formatPatchReport } from "./patch.js";
export type { PatchCase, PatchDefinition, PatchReport, PatchCandidateResult, ArmSummary } from "./patch.js";
