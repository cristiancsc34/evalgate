import { describe, expect, it } from "vitest";
import { checkSteps } from "./index.js";

describe("checkSteps", () => {
  it("passes when steps match", () => {
    expect(checkSteps(["search"], ["search"]).exitCode).toBe(0);
  });

  it("fails and describes changed steps", () => {
    expect(checkSteps(["search"], ["loop"])).toEqual({
      exitCode: 1,
      message: "Step 1: search -> loop"
    });
  });
});
