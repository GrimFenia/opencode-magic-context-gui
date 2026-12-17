import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

const GUI = fileURLToPath(new URL("../gui/", import.meta.url))
const read = (rel: string) => readFileSync(join(GUI, rel), "utf8")

/** Reads a top-level `key = <value>` line of plugin.toml (before any [[table]]). */
function tomlValue(toml: string, key: string): unknown {
  const head = toml.split(/^\[\[/m)[0]
  const match = head.match(new RegExp(`^${key}\\s*=\\s*(.+?)\\s*$`, "m"))
  if (!match) return undefined
  return JSON.parse(match[1])
}

function jsFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    if (name === "lib" || name === "node_modules") continue
    const full = join(dir, name)
    if (statSync(full).isDirectory()) out.push(...jsFiles(full))
    else if (name.endsWith(".js")) out.push(full)
  }
  return out
}

describe("gui/plugin.toml", () => {
  const toml = read("plugin.toml")
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))

  it("declares id, contract, capabilities and version", () => {
    expect(tomlValue(toml, "id")).toBe("magic-context-gui")
    expect(tomlValue(toml, "contract")).toBe("1.21")
    expect(tomlValue(toml, "capabilities")).toEqual(["server-write"])
    expect(tomlValue(toml, "version")).toBe(pkg.version)
  })

  it("declares the compact store", () => {
    expect(toml).toMatch(/^\[\[stores\]\]\s*\r?\nname\s*=\s*"compact"/m)
  })
})

describe("gui/init.js + menu", () => {
  const src = read("init.js")

  it("registers exactly one + menu entry: its own item with the shortcut, not the panel launcher", () => {
    expect(src).toMatch(/launcher:\s*false/)
    expect(src.match(/menu:\s*"session\.panel"/g)?.length).toBe(1)
    expect(src).toMatch(/keybind:\s*"magic-context-gui\.toggle"/)
  })
})

describe("gui i18n", () => {
  const en: Record<string, string> = JSON.parse(read("locales/en.json"))

  it("every I18n.T / t key used in gui/**/*.js exists in locales/en.json", () => {
    const used = new Set<string>()
    for (const file of jsFiles(GUI)) {
      const src = readFileSync(file, "utf8")
      for (const m of src.matchAll(/(?:\bI18n\.T|\bt)\(\s*"([^"]+)"/g)) used.add(m[1])
    }
    expect(used.size).toBeGreaterThan(0)
    for (const key of used) expect(en, key).toHaveProperty([key])
  })

  it("every key in locales/en.json is used by gui/**/*.js", () => {
    const src = jsFiles(GUI)
      .map((f) => readFileSync(f, "utf8"))
      .join("\n")
    for (const key of Object.keys(en)) expect(src, key).toContain(`"${key}"`)
  })

  it("has the strings the brief requires", () => {
    expect(en["panel.title"]).toBe("Magic Context")
    expect(en["menu.open"]).toBe("Magic Context")
    expect(en["command.toggle"]).toBe("Toggle Magic Context")
    expect(en["state.off"]).toBe("MC · off")
    expect(en["state.remote"]).toBe("MC · remote")
    expect(en["state.unavailable.hint"]).toContain("Settings › Extensions › Plugins")
  })
})
