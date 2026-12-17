import { describe, expect, it } from "vitest"
import { createVisibilityTracker } from "../src/core/visibility"

describe("createVisibilityTracker", () => {
  it("visible within 10s of an active header render", () => {
    let t = 1_000
    const v = createVisibilityTracker(() => t)
    v.markHeader(true)
    t += 9_999
    expect(v.isVisible(false)).toBe(true)
  })

  it("not visible after 10s", () => {
    let t = 1_000
    const v = createVisibilityTracker(() => t)
    v.markHeader(true)
    t += 10_001
    expect(v.isVisible(false)).toBe(false)
  })

  it("inactive header render does not count", () => {
    const v = createVisibilityTracker(() => 5)
    v.markHeader(false)
    expect(v.isVisible(false)).toBe(false)
  })

  it("open panel is visible", () => {
    const v = createVisibilityTracker(() => 5)
    expect(v.isVisible(true)).toBe(true)
  })
})
