import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseTrace, type AgentTrace } from "./trace.js";
import {
  ToolCacheMissError,
  ToolResultCache,
  canonicalJson,
  replayTrace,
  toolCacheKey,
  trajectorySignatures
} from "./replay.js";

function loadFixture(): AgentTrace {
  const raw = JSON.parse(
    readFileSync(new URL("../fixtures/support-order-status.json", import.meta.url), "utf8")
  ) as unknown;
  return parseTrace(raw);
}

describe("tool result cache", () => {
  it("hashes arguments independently of key order", () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: [3, { z: 1, y: 2 }] } })).toBe(
      canonicalJson({ a: { c: [3, { y: 2, z: 1 }], d: 2 }, b: 1 })
    );
    expect(toolCacheKey("lookup_order", { orderId: "A-1042", locale: "en" })).toBe(
      toolCacheKey("lookup_order", { locale: "en", orderId: "A-1042" })
    );
    expect(toolCacheKey("lookup_order", { orderId: "A-1042" })).not.toBe(
      toolCacheKey("lookup_order", { orderId: "A-1043" })
    );
  });

  it("records one entry per completed tool call in the trace", () => {
    const cache = ToolResultCache.fromTrace(loadFixture());
    expect(cache.size).toBe(1);
    expect(cache.lookup("lookup_order", { orderId: "A-1042" })).toEqual({
      toolName: "lookup_order",
      result: { status: "shipped", eta: "2027-01-04" }
    });
  });
});

describe("replayTrace", () => {
  it("produces the same trajectory when the same trace is replayed 100 times", () => {
    const trace = loadFixture();
    const cache = ToolResultCache.fromTrace(trace);
    const first = JSON.stringify(trajectorySignatures(replayTrace(trace, { cache })));
    for (let i = 0; i < 100; i++) {
      const again = replayTrace(loadFixture(), { cache });
      expect(JSON.stringify(trajectorySignatures(again))).toBe(first);
      expect(again.cacheHits).toBe(1);
      expect(again.cacheMisses).toBe(0);
    }
  });

  it("serves tool results from the cache instead of the recorded result", () => {
    const trace = loadFixture();
    const cache = new ToolResultCache();
    cache.record("lookup_order", { orderId: "A-1042" }, { toolName: "lookup_order", result: { status: "cancelled" } });
    const replay = replayTrace(trace, { cache });
    const toolResult = replay.trajectory.find((event) => event.type === "tool_result");
    expect(toolResult?.source).toBe("cache");
    expect(toolResult?.signature).toBe('tool_result lookup_order {"status":"cancelled"}');
  });

  it("fails on a cache miss by default and falls back to the recording when asked", () => {
    const trace = loadFixture();
    const empty = new ToolResultCache();
    expect(() => replayTrace(trace, { cache: empty })).toThrow(ToolCacheMissError);
    const fallback = replayTrace(trace, { cache: empty, onMiss: "record" });
    expect(fallback.cacheMisses).toBe(1);
    expect(fallback.trajectory.find((event) => event.type === "tool_result")?.signature).toBe(
      'tool_result lookup_order {"eta":"2027-01-04","status":"shipped"}'
    );
  });
});
