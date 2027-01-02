import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { runCli } from "./check.js";

const suite = (name: string): string => fileURLToPath(new URL(`../../../suites/${name}.json`, import.meta.url));

describe("evalgate patch", () => {
  it("prints the A/B comparison and recommendation for a failing suite", () => {
    const result = runCli(["patch", "--suite", suite("support-adversarial-vulnerable"), "--baseline", "main"]);
    expect(result.exitCode).toBe(0);
    expect(result.output).toContain("Arm A (current): 20 cases with regressions");
    expect(result.output).toContain("Arm B [combined]");
    expect(result.output).toContain("Recommended patch: combined");
  });

  it("returns exit code 2 for missing files or flags", () => {
    expect(runCli(["patch", "--suite", suite("does-not-exist"), "--baseline", "main"]).exitCode).toBe(2);
    expect(runCli(["patch", "--suite", suite("support")]).exitCode).toBe(2);
    expect(runCli(["patch", "--suite", suite("support"), "--baseline", "release"]).exitCode).toBe(2);
  });
});
