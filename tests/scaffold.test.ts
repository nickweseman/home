import { describe, expect, it } from "vitest";
import { BUILD_SHA } from "../shared/buildMeta";

describe("scaffold", () => {
  it("exports a non-empty build sha", () => {
    expect(typeof BUILD_SHA).toBe("string");
    expect(BUILD_SHA.length).toBeGreaterThan(0);
  });
});
