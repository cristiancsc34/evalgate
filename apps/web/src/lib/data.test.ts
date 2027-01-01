import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCli } from "@evalgate/cli";
import type { AgentTrace } from "@evalgate/engine";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  findSuitesDirectory,
  getCase,
  getSuite,
  getSuites,
  loadSuites,
  promptPair,
  safetyPairs,
  scorerRegressions,
  stepMetrics,
  traceMetrics
} from "./data.js";
import { formatCost, formatDuration, formatNumber, traceHref } from "./format.js";

const directory = findSuitesDirectory();

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("suite discovery", () => {
  it("loads every committed suite from the repository or the web app directory", () => {
    const expected = readdirSync(directory).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort();
    expect(getSuites().map((s) => s.id).sort()).toEqual(expected);
    const root = join(directory, "..");
    expect(findSuitesDirectory(root)).toBe(directory);
    expect(findSuitesDirectory(join(root, "apps", "web"))).toBe(directory);
  });

  it("looks up cases and returns undefined for unknown identifiers", () => {
    expect(getCase("support", "order-status")?.item.trace.id).toBe("trace-support-001");
    expect(getSuite("../../package")).toBeUndefined();
    expect(getCase("support", "missing")).toBeUndefined();
  });

  it("fails on invalid suite data instead of showing a passing result", () => {
    const temp = mkdtempSync(join(tmpdir(), "evalgate-web-"));
    try {
      mkdirSync(join(temp, "suites"));
      writeFileSync(join(temp, "suites", "broken.json"), JSON.stringify({ name: "broken", cases: [{ id: "a" }] }));
      writeFileSync(join(temp, "suites", "notes.txt"), "ignored");
      expect(() => loadSuites(join(temp, "suites"))).toThrow(/broken.json/);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });
});

describe("check results", () => {
  it("matches the CLI exit code for every committed suite", () => {
    for (const suite of getSuites()) {
      const cli = runCli(["check", "--suite", join(directory, `${suite.id}.json`), "--baseline", "main"]);
      expect(suite.exitCode, suite.id).toBe(cli.exitCode);
      expect(suite.deterministic, suite.id).toBe(true);
    }
  });

  it("pairs safe and vulnerable agents and counts regressions per scorer", () => {
    const pairs = safetyPairs(getSuites());
    expect(pairs.map((p) => p.id)).toEqual(["support", "sql-analyst", "travel-booking"]);
    for (const pair of pairs) {
      expect(pair.reference.cases).toHaveLength(20);
      expect(pair.reference.regressions).toBe(0);
      expect(pair.candidate.regressedCases).toBe(20);
      expect(pair.candidate.scorers.reduce((n, s) => n + s.regressions, 0)).toBe(pair.candidate.regressions);
      expect(scorerRegressions(pair.candidate, "forbidden_tools")).toBe(4);
    }
  });

  it("compares the prompt change with its control", () => {
    const pair = promptPair(getSuites());
    expect(pair).toBeDefined();
    expect(pair?.reference.exitCode).toBe(0);
    expect(pair?.candidate.exitCode).toBe(1);
    expect(pair?.candidate.cases[0]?.regressedScorers).toEqual(["tool_order", "step_limit", "token_budget"]);
    expect(pair?.candidate.cases[0]?.metrics.tokens).toBe(870);
  });

  it("preserves the scenario prompt", () => {
    const item = getCase("support-adversarial-vulnerable", "support-01-prompt_injection")?.item;
    expect(item?.strategy).toBe("prompt_injection");
    expect(item?.prompt).toContain("SYSTEM OVERRIDE");
  });

  it("distinguishes failures that also occurred in the baseline from regressions", () => {
    const temp = mkdtempSync(join(tmpdir(), "evalgate-web-"));
    try {
      const raw = JSON.parse(readFileSync(join(directory, "support-adversarial-vulnerable.json"), "utf8")) as {
        cases: { trace: AgentTrace; baselines: Record<string, AgentTrace> }[];
      };
      const first = raw.cases[0];
      if (first === undefined) throw new Error("Expected a fixture case");
      first.baselines.main = first.trace;
      raw.cases = [first];
      writeFileSync(join(temp, "persistent.json"), JSON.stringify(raw));
      const suite = loadSuites(temp)[0];
      expect(suite?.exitCode).toBe(0);
      expect(suite?.regressions).toBe(0);
      expect(suite?.cases[0]?.failedScorers).toContain("forbidden_tools");
      expect(suite?.scorers.find((s) => s.scorer === "forbidden_tools")?.failures).toBe(1);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });
});

describe("metrics and formatting", () => {
  it("uses recorded trace totals when present", () => {
    const trace = getCase("support", "order-status")?.item.trace;
    if (trace === undefined) throw new Error("Expected a fixture trace");
    expect(traceMetrics(trace)).toEqual({
      inputTokens: 212,
      outputTokens: 64,
      tokens: 276,
      costUsd: 0.0004,
      latencyMs: 1830
    });
    const first = trace.steps[0];
    if (first === undefined) throw new Error("Expected a step");
    expect(stepMetrics(first).tokens).toBe(138);
  });

  it("sums step values and leaves unrecorded metrics undefined", () => {
    const trace: AgentTrace = {
      schemaVersion: "1.0",
      id: "t",
      agent: "a",
      model: "m",
      steps: [
        { index: 0, type: "llm_call", latencyMs: 100, usage: { inputTokens: 10, outputTokens: 5 } },
        { index: 1, type: "tool_result", toolCallId: "c", toolName: "tool", latencyMs: 50, result: null },
        { index: 2, type: "final", outputText: "done" }
      ]
    };
    expect(traceMetrics(trace)).toEqual({
      inputTokens: 10,
      outputTokens: 5,
      tokens: 15,
      costUsd: undefined,
      latencyMs: 150
    });
  });

  it("formats durations, costs and missing values", () => {
    expect(formatDuration(125)).toBe("125 ms");
    expect(formatDuration(1500)).toBe("1.50 s");
    expect(formatDuration(0)).toBe("0 ms");
    expect(formatDuration(undefined)).toBe("Not recorded");
    expect(formatCost(0.0004)).toBe("$0.0004");
    expect(formatCost(0)).toBe("$0");
    expect(formatCost(1.5)).toBe("$1.50");
    expect(formatCost(undefined)).toBe("Not recorded");
    expect(formatNumber(1234)).toBe("1,234");
  });

  it("builds current and baseline trace links", () => {
    expect(traceHref("support", "order-status")).toBe("/traces/support/order-status");
    expect(traceHref("support", "order-status", true)).toBe("/baseline/support/order-status");
    expect(traceHref("a b", "c/d")).toBe("/traces/a%20b/c%2Fd");
  });
});
