import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { build } from "esbuild"
import { describe, expect, it } from "vitest"
// @ts-expect-error plain .mjs build script
import { coreBuildOptions } from "../scripts/build.mjs"

const OUT = new URL("../gui/lib/core.js", import.meta.url)

describe("gui/lib/core.js", () => {
  it("contains no require( call", () => {
    expect(readFileSync(OUT, "utf8")).not.toMatch(/require\s*\(/)
  })

  it("exposes the portable API", () => {
    const core = createRequire(import.meta.url)("../gui/lib/core.js")
    for (const name of [
      "createSnapshotStore",
      "toSnapshotResult",
      "createVisibilityTracker",
      "buildHeaderSummary",
      "resolveAvailability",
      "compactTokens",
    ]) {
      expect(typeof core[name], name).toBe("function")
    }
  })

  it("builds deterministically", async () => {
    const result = await build({ ...coreBuildOptions, write: false })
    const fresh = Buffer.from(result.outputFiles![0].contents)
    expect(readFileSync(OUT).equals(fresh)).toBe(true)
  })
})
