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
    const files: string[] = JSON.parse(out)[0].files.map((f: { path: string }) => f.path.replace(/\\/g, "/"))
    for (const f of ["gui/plugin.toml", "gui/init.js", "gui/lib/core.js", "gui/lib/package.json", "dist/server.js"]) {
      expect(files).toContain(f)
    }
    expect(files).not.toContain("gui/tsconfig.json")
    expect(files.filter((f) => f.endsWith(".tsx"))).toEqual([])
    expect(files).not.toContain("dist/gui-experimental.cjs")
  }, 60_000)
})
