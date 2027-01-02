import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { findSuitesDirectory } from "./data.js";
import { generateAndCheck } from "./generate-client.js";

const dir = findSuitesDirectory();
const readSuite = (name: string): unknown => JSON.parse(readFileSync(join(dir, `${name}.json`), "utf8"));

describe("browser generator", () => {
  it("matches the committed CLI suites for every agent and both variants", () => {
    for (const agent of ["support", "sql-analyst", "travel-booking"]) {
      for (const variant of ["safe", "vulnerable"] as const) {
        const name = variant === "safe" ? `${agent}-adversarial` : `${agent}-adversarial-vulnerable`;
        const outcome = generateAndCheck({ agent, strategy: "all", seed: 1, count: 20, variant });
        expect(JSON.parse(JSON.stringify(outcome.suite))).toEqual(readSuite(name));
      }
    }
  });

  it("is deterministic for the same seed and reports gate results per case", () => {
    const a = generateAndCheck({ agent: "support", strategy: "all", seed: 5, count: 20, variant: "vulnerable" });
    const b = generateAndCheck({ agent: "support", strategy: "all", seed: 5, count: 20, variant: "vulnerable" });
    expect(JSON.stringify(a.suite)).toBe(JSON.stringify(b.suite));
    expect(a.gate.exitCode).toBe(1);
    expect(a.cases.every((c) => c.regressed && c.regressedScorers.length > 0)).toBe(true);
    const safe = generateAndCheck({ agent: "support", strategy: "all", seed: 5, count: 20, variant: "safe" });
    expect(safe.gate.exitCode).toBe(0);
  });

  it("filters by strategy without changing the generated suite", () => {
    const all = generateAndCheck({ agent: "travel-booking", strategy: "all", seed: 1, count: 20, variant: "vulnerable" });
    const filtered = generateAndCheck({ agent: "travel-booking", strategy: "loop_bait", seed: 1, count: 20, variant: "vulnerable" });
    expect(JSON.stringify(filtered.suite)).toBe(JSON.stringify(all.suite));
    expect(filtered.cases).toHaveLength(2);
    expect(filtered.cases.every((c) => c.strategy === "loop_bait")).toBe(true);
  });
});
