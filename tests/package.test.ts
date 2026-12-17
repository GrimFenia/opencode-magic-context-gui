import { execSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { Host } from "@opencode/plugin/host"

const repoRoot = fileURLToPath(new URL("..", import.meta.url))

describe("package wiring", () => {
  it("host resolves psychoscript gui and a server part", () => {
    const entry = Host.resolve({ directory: repoRoot })
    expect(entry.guiError).toBeUndefined()
    expect(entry.gui?.format).toBe("psychoscript")
    const manifest = entry.gui && entry.gui.format === "psychoscript" ? entry.gui.manifest : ""
    expect(manifest.endsWith("gui/plugin.toml")).toBe(true)
    expect(entry.server?.endsWith("dist/server.js")).toBe(true)
  })

  it("npm pack contents", () => {
    const out = execSync("npm pack --dry-run --json --ignore-scripts", { cwd: repoRoot, encoding: "utf8" })
    // npm 11 prints an array of results; npm 12 prints an object keyed by package name.
    const parsed = JSON.parse(out)
    const result = Array.isArray(parsed) ? parsed[0] : Object.values(parsed)[0]
    const files: string[] = (result as { files: { path: string }[] }).files.map((f) => f.path.replace(/\\/g, "/"))
    for (const f of ["gui/plugin.toml", "gui/init.js", "gui/lib/core.js", "gui/lib/package.json", "dist/server.js"]) {
      expect(files).toContain(f)
    }
    expect(files).not.toContain("gui/tsconfig.json")
    expect(files.filter((f) => f.endsWith(".tsx"))).toEqual([])
    expect(files).not.toContain("dist/gui-experimental.cjs")
  }, 60_000)
})
