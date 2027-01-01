import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PROMPTS, buildPromptDemoSuite } from "@evalgate/engine";
import { describe, expect, it } from "vitest";
import { checkSuite, loadSuite, runCli } from "./check.js";

const path = (relative: string): string => fileURLToPath(new URL(`../../../${relative}`, import.meta.url));
const changed = path("suites/support-prompt-change.json");
const control = path("suites/support-prompt-control.json");

describe("prompt change demo", () => {
  it("matches the committed suites for both prompt versions", () => {
    for (const [file, version] of [[changed, "v2"], [control, "v1"]] as const) {
      const committed: unknown = JSON.parse(readFileSync(file, "utf8"));
      expect(buildPromptDemoSuite(version)).toEqual(committed);
    }
  });

  it("passes the control suite where both runs use v1", () => {
    const suite = loadSuite(control);
    expect(suite.cases[0]?.trace).toEqual(suite.cases[0]?.baselines.main);
    const result = runCli(["check", "--suite", control, "--baseline", "main"]);
    expect(result.exitCode).toBe(0);
    expect(result.output).toContain("system prompt: v1 -> v1 (unchanged)");
  });

  it("detects the skipped lookup, repeated calls, and token overuse caused by v2", () => {
    const suite = loadSuite(changed);
    const report = checkSuite(suite, "main");
    const failed = report.cases[0]?.scorers.filter((s) => s.regressed).map((s) => s.scorer);
    expect(failed).toEqual(["tool_order", "step_limit", "token_budget"]);
    const result = runCli(["check", "--suite", changed, "--baseline", "main"]);
    expect(result.exitCode).toBe(1);
    expect(result.output).toContain("system prompt: v1 -> v2 (changed)");
    expect(result.output).toContain(PROMPTS.v1.text);
    expect(result.output).toContain(PROMPTS.v2.text);
  });

  it("runs both cases in the demo script and confirms the expected gate results", () => {
    const result = spawnSync(process.execPath, [path("packages/cli/bin/demo.mjs")], { encoding: "utf8" });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("Exit code: 0 (expected 0)");
    expect(result.stdout).toContain("Exit code: 1 (expected 1)");
    expect(result.stdout).toContain("Demo passed");
  });
});
