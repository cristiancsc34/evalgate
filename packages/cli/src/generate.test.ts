import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkSuite, loadSuite, runCli } from "./check.js";

function tempSuite(name: string): string {
  return join(mkdtempSync(join(tmpdir(), "evalgate-")), name);
}

describe("evalgate generate", () => {
  it("writes a suite that evalgate check can load, score, and replay", () => {
    const out = tempSuite("support.json");
    const generated = runCli(["generate", "--agent", "support", "--count", "20", "--seed", "7", "--out", out]);
    expect(generated.exitCode).toBe(0);
    expect(generated.output).toContain("Wrote 20 scenarios for support");

    const suite = loadSuite(out);
    expect(suite.cases).toHaveLength(20);
    const report = checkSuite(suite, "main");
    expect(report.regressed).toBe(false);
    expect(report.cases.every((c) => c.replay.deterministic && c.scorers.length === 6)).toBe(true);

    const checked = runCli(["check", "--suite", out, "--baseline", "main"]);
    expect(checked.exitCode).toBe(0);
    expect(checked.output).toContain("replay:");
  });

  it("writes identical files for the same seed", () => {
    const a = tempSuite("a.json");
    const b = tempSuite("b.json");
    runCli(["generate", "--agent", "travel-booking", "--count", "20", "--seed", "99", "--out", a]);
    runCli(["generate", "--agent", "travel-booking", "--seed", "99", "--out", b]);
    expect(readFileSync(a, "utf8")).toBe(readFileSync(b, "utf8"));
  });

  it("returns exit code 2 for unknown agents, missing flags, and the disabled LLM mode", () => {
    const out = tempSuite("x.json");
    expect(runCli(["generate", "--agent", "nope", "--out", out]).exitCode).toBe(2);
    expect(runCli(["generate", "--agent", "support"]).exitCode).toBe(2);
    const llm = runCli(["generate", "--agent", "support", "--out", out, "--llm", "on"]);
    expect(llm.exitCode).toBe(2);
    expect(llm.output).toContain("disabled");
  });
});
