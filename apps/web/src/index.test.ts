import { describe, expect, it } from "vitest";
import { formatDuration } from "./index.js";

describe("formatDuration", () => {
  it("formats milliseconds and seconds", () => {
    expect(formatDuration(125)).toBe("125 ms");
    expect(formatDuration(1500)).toBe("1.50 s");
  });
});
