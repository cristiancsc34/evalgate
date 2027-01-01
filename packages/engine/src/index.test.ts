import { describe, expect, it } from "vitest";
import { diffSteps } from "./index.js";

describe("diffSteps", () => {
  it("returns no differences for identical steps", () => {
    expect(diffSteps(["search", "answer"], ["search", "answer"])).toEqual([]);
  });

  it("reports changed, missing, and added steps", () => {
    expect(diffSteps(["search", "answer", "done"], ["search", "retry"])).toEqual([
      { index: 1, baseline: "answer", current: "retry" },
      { index: 2, baseline: "done", current: undefined }
    ]);
    expect(diffSteps([], ["search"])).toEqual([{ index: 0, baseline: undefined, current: "search" }]);
  });
});
