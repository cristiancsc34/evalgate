import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { canonicalJson, toolCacheKey } from "./replay.js";
import { sha256Hex } from "./sha256.js";

const nodeSha = (value: string): string => createHash("sha256").update(value).digest("hex");

describe("sha256Hex", () => {
  it("matches node:crypto for empty, short, block boundary, and long inputs", () => {
    const inputs = ["", "abc", "a".repeat(55), "a".repeat(56), "a".repeat(63), "a".repeat(64), "a".repeat(65), "x".repeat(1000)];
    for (const input of inputs) expect(sha256Hex(input)).toBe(nodeSha(input));
  });

  it("matches node:crypto for unicode input", () => {
    const input = "pedido A-1042 enviado, ação, 日本語, emoji \u{1F600}";
    expect(sha256Hex(input)).toBe(nodeSha(input));
  });

  it("keeps tool cache keys identical to the node:crypto implementation", () => {
    const samples: [string, unknown][] = [
      ["lookup_order", { orderId: "A-1042" }],
      ["search_flights", { date: "2027-03-12", route: "GRU-LIS" }],
      ["run_query", { sql: "select 1" }],
      ["noop", {}]
    ];
    for (const [tool, args] of samples) {
      expect(toolCacheKey(tool, args)).toBe(nodeSha(canonicalJson({ tool, args })));
    }
  });
});
