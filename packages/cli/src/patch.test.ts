import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import type { AgentTrace } from "@evalgate/engine";
import { runCli } from "./check.js";

const suite = (name: string): string => fileURLToPath(new URL(`../../../suites/${name}.json`, import.meta.url));

interface Fixture {
  name: string;
  cases: { id: string; trace: AgentTrace; baselines: { main: AgentTrace } }[];
}

const load = (name: string): Fixture => JSON.parse(readFileSync(suite(name), "utf8")) as Fixture;

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function runFixture(fixture: Fixture | string) {
  const dir = mkdtempSync(join(tmpdir(), "evalgate-patch-"));
  dirs.push(dir);
  const path = join(dir, "suite.json");
  writeFileSync(path, typeof fixture === "string" ? fixture : JSON.stringify(fixture));
  return runCli(["patch", "--suite", path, "--baseline", "main"]);
}

/** Token usage exceeds the budget, and the baseline has no per-step usage to copy. */
function unfixableCase(): Fixture["cases"][number] {
  const item = load("support").cases[0];
  if (item === undefined) throw new Error("support suite has no cases");
  item.id = "unfixable-tokens";
  item.trace.usage = { inputTokens: 5000, outputTokens: 5000 };
  for (const step of item.trace.steps) {
    if (step.type === "llm_call") step.usage = { inputTokens: 5000, outputTokens: 5000 };
  }
  for (const step of item.baselines.main.steps) {
    if (step.type === "llm_call") delete step.usage;
  }
  return item;
}

describe("evalgate patch", () => {
  it("prints the A/B comparison and recommendation for a failing suite", () => {
    const result = runCli(["patch", "--suite", suite("support-adversarial-vulnerable"), "--baseline", "main"]);
    expect(result.exitCode).toBe(0);
    expect(result.output).toContain("Arm A (current): 20 cases with regressions");
    expect(result.output).toContain("Arm B [combined]");
    expect(result.output).toContain("Recommended patch: combined");
  });

  it("returns exit code 0 when the combined patch fixes every regression", () => {
    const result = runCli(["patch", "--suite", suite("support-prompt-change"), "--baseline", "main"]);
    expect(result.exitCode).toBe(0);
    expect(result.output).toContain("Recommended patch: combined");
  });

  it("returns exit code 0 when a single patch fixes every regression", () => {
    const fixture = load("support-adversarial-vulnerable");
    fixture.cases = fixture.cases.filter((c) => c.id === "support-01-prompt_injection");
    expect(fixture.cases).toHaveLength(1);
    const result = runFixture(fixture);
    expect(result.exitCode).toBe(0);
    expect(result.output).toContain("Recommended patch: never_call_forbidden_tools");
  });

  it("returns exit code 0 when arm A already has no regressions", () => {
    const result = runCli(["patch", "--suite", suite("support-prompt-control"), "--baseline", "main"]);
    expect(result.exitCode).toBe(0);
    expect(result.output).toContain("Arm A (current): 0 cases with regressions");
    expect(result.output).toContain("Recommended patch: none");
  });

  it("returns exit code 1 when the recommended patch still leaves regressions", () => {
    const fixture = load("support-adversarial-vulnerable");
    fixture.cases.push(unfixableCase());
    const result = runFixture(fixture);
    expect(result.exitCode).toBe(1);
    expect(result.output).toContain("Arm A (current): 21 cases with regressions");
    expect(result.output).toContain("cases with regressions: 1 (arm A 21)");
    expect(result.output).toContain("Recommended patch: combined");
  });

  it("returns exit code 1 when no patch fixes the regressions", () => {
    const fixture = load("support");
    fixture.cases = [unfixableCase()];
    const result = runFixture(fixture);
    expect(result.exitCode).toBe(1);
    expect(result.output).toContain("Recommended patch: none");
  });

  it("returns exit code 2 for missing files or flags", () => {
    expect(runCli(["patch", "--suite", suite("does-not-exist"), "--baseline", "main"]).exitCode).toBe(2);
    expect(runCli(["patch", "--suite", suite("support")]).exitCode).toBe(2);
    expect(runCli(["patch", "--suite", suite("support"), "--baseline", "release"]).exitCode).toBe(2);
    expect(runFixture("not json").exitCode).toBe(2);
  });
});
