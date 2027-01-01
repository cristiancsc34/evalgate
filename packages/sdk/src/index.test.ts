import { describe, expect, it } from "vitest";
import { captureCall, type CapturedCall } from "./index.js";

describe("captureCall", () => {
  it("returns the result and records duration", async () => {
    const calls: CapturedCall<string>[] = [];
    const times = [100, 125];
    const result = await captureCall("lookup", async () => "found", (c) => calls.push(c), () => times.shift() ?? 0);
    expect(result).toBe("found");
    expect(calls).toEqual([{ name: "lookup", startedAt: 100, durationMs: 25, status: "ok", output: "found" }]);
  });

  it("records and rethrows failures", async () => {
    const calls: CapturedCall<never>[] = [];
    await expect(
      captureCall("lookup", async () => { throw new Error("offline"); }, (c) => calls.push(c), () => 5)
    ).rejects.toThrow("offline");
    expect(calls).toEqual([{ name: "lookup", startedAt: 5, durationMs: 0, status: "error", error: "offline" }]);
  });
});
