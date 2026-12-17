import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { beforeAll, describe, expect, it } from "vitest"
import { CATEGORY_COLORS, buildBarSegments, buildTokenSegments } from "../src/core/palette"
import type { SessionSnapshotEntry } from "../src/core/snapshot-store"
import type { SidebarSnapshot } from "../src/core/types"

const require = createRequire(import.meta.url)

interface FakeNode {
  type: string
  content?: string | number
  props?: Record<string, unknown>
  children: FakeNode[]
}

/** Every constructor returns `{ type, props, children }`; `text` keeps its content; `hex` is the identity. */
const ui = new Proxy(
  {},
  {
    get(_target, name: string) {
      if (name === "hex") return (c: string) => c
      if (name === "text")
        return (content: string | number, props?: Record<string, unknown>) => ({
          type: "text",
          content,
          props,
          children: [],
        })
      return (props?: Record<string, unknown>, children?: unknown) => ({
        type: name,
        props,
        children: Array.isArray(children) ? children.filter((c) => c && typeof c === "object") : [],
      })
    },
  },
)

function walk(node: FakeNode | null | undefined, visit: (n: FakeNode) => void): void {
  if (!node || typeof node !== "object") return
  visit(node)
  for (const child of node.children ?? []) walk(child, visit)
}

function texts(node: FakeNode): string[] {
  const out: string[] = []
  walk(node, (n) => {
    if (n.type === "text") out.push(String(n.content))
  })
  return out
}

function allText(node: FakeNode): string {
  return texts(node).join("\n")
}

function colors(node: FakeNode): string[] {
  const out: string[] = []
  walk(node, (n) => {
    if (n.props && typeof n.props.fill === "string") out.push(n.props.fill)
  })
  return out
}

function find(node: FakeNode, pred: (n: FakeNode) => boolean): FakeNode[] {
  const out: FakeNode[] = []
  walk(node, (n) => {
    if (pred(n)) out.push(n)
  })
  return out
}

const en: Record<string, string> = JSON.parse(readFileSync(new URL("../gui/locales/en.json", import.meta.url), "utf8"))
const t = (key: string, args?: Record<string, unknown>): string =>
  (en[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(args?.[name] ?? ""))

function makeSnapshot(overrides: Partial<SidebarSnapshot> = {}): SidebarSnapshot {
  return {
    sessionId: "ses_A",
    usagePercentage: 42.3,
    inputTokens: 85_000,
    contextLimit: 200_000,
    executeThreshold: 65,
    systemPromptTokens: 10_000,
    docsTokens: 0,
    compartmentTokens: 20_000,
    factTokens: 0,
    memoryTokens: 5_000,
    profileTokens: 0,
    conversationTokens: 30_000,
    toolCallTokens: 15_000,
    toolDefinitionTokens: 5_000,
    compartmentCount: 3,
    memoryCount: 12,
    memoryBlockCount: 4,
    pendingOpsCount: 0,
    historianRunning: false,
    sessionNoteCount: 0,
    readySmartNoteCount: 0,
    lastTransformError: null,
    lastDreamerRunAt: null,
    ...overrides,
  }
}

function entry(overrides: Partial<SessionSnapshotEntry> = {}): SessionSnapshotEntry {
  return { status: "ok", snapshot: makeSnapshot(), stale: false, loading: false, updatedAt: 1, ...overrides }
}

const unavailable = (): SessionSnapshotEntry =>
  entry({ status: "unavailable", snapshot: null, reason: "rpc_error", message: "rpc.unavailable" })

const noop = () => {}
const headerCtx = (over: Record<string, unknown> = {}) => ({ dark: true, isLocal: true, onPress: noop, t, ...over })
const panelState = (over: Record<string, unknown> = {}) => ({
  dark: true,
  isLocal: true,
  compact: false,
  hovered: null,
  onRefresh: noop,
  onToggleCompact: noop,
  onHover: noop,
  t,
  ...over,
})

let renderHeader: (ui: unknown, entry: SessionSnapshotEntry, ctx: unknown) => FakeNode
let renderPanel: (ui: unknown, entry: SessionSnapshotEntry, state: unknown) => FakeNode
let tokenBar: (ui: unknown, segments: unknown[], opts: unknown) => FakeNode

beforeAll(async () => {
  ;({ renderHeader } = require("../gui/render/header.js"))
  ;({ renderPanel } = require("../gui/render/panel.js"))
  ;({ tokenBar } = require("../gui/render/bar.js"))
})

describe("header pill", () => {
  it("header shows pressure and tokens", () => {
    const node = renderHeader(ui, entry(), headerCtx())
    expect(texts(node)).toContain("42.3% / 65%")
    expect(texts(node)).toContain("85K/200K")
  })

  it("header bar uses category colors", () => {
    const node = renderHeader(ui, entry(), headerCtx())
    const expected = buildBarSegments(buildTokenSegments(makeSnapshot(), "dark")).map((s) => CATEGORY_COLORS[s.key])
    expect(expected.length).toBeGreaterThan(0)
    expect(colors(node)).toEqual(expect.arrayContaining(expected))
  })

  it("header shows MC · off when unavailable", () => {
    expect(texts(renderHeader(ui, unavailable(), headerCtx()))).toContain("MC · off")
  })

  it("remote + unavailable → MC · remote", () => {
    const node = renderHeader(ui, unavailable(), headerCtx({ isLocal: false }))
    expect(texts(node)).toContain("MC · remote")
    expect(texts(node)).not.toContain("MC · off")
  })

  it("remote + ok → numbers", () => {
    const node = renderHeader(ui, entry(), headerCtx({ isLocal: false }))
    expect(texts(node)).toContain("42.3% / 65%")
    expect(texts(node)).not.toContain("MC · remote")
  })

  it("press on the pill calls onPress", () => {
    let pressed = 0
    const node = renderHeader(ui, entry(), headerCtx({ onPress: () => (pressed += 1) }))
    const presses = find(node, (n) => typeof n.props?.onPress === "function")
    expect(presses.length).toBe(1)
    ;(presses[0].props!.onPress as () => void)()
    expect(pressed).toBe(1)
  })

  it("stale entry gets a warning dot and a stale tooltip with the message", () => {
    const fresh = renderHeader(ui, entry(), headerCtx())
    const stale = renderHeader(ui, entry({ stale: true, message: "rpc.unavailable" }), headerCtx())
    const dots = (n: FakeNode) => find(n, (x) => x.props?.role === "status")
    expect(dots(fresh)).toHaveLength(0)
    expect(dots(stale)).toHaveLength(1)
    expect(dots(stale)[0].props!.fill).toBe("status-warning")
    const tip = allText(stale)
    expect(tip).toContain(t("state.stale", { message: "rpc.unavailable" }))
    expect(tip).toContain("rpc.unavailable")
    expect(allText(fresh)).not.toContain("rpc.unavailable")
  })
})

describe("side panel", () => {
  it("panel lists section titles", () => {
    const snap = makeSnapshot({
      tailHygiene: { u: 1_000, t: 2_000, severity: 0.5, evaluable: true },
      pendingOpsCount: 2,
      lastDreamerRunAt: Date.now() - 120_000,
      totalInputTokens: 1_200_000,
    })
    const out = texts(renderPanel(ui, entry({ snapshot: snap }), panelState()))
    for (const title of ["Hygiene", "Historian", "Memory", "Status", "Dreamer", "Stats"]) {
      expect(out, title).toContain(title)
    }
  })

  it("panel shows the unavailable hint", () => {
    expect(allText(renderPanel(ui, unavailable(), panelState()))).toContain("Settings › Extensions › Plugins")
  })

  it("remote + unavailable shows the remote note instead of the hint", () => {
    const out = allText(renderPanel(ui, unavailable(), panelState({ isLocal: false })))
    expect(out).toContain(t("state.remoteBody"))
    expect(out).not.toContain("Settings › Extensions › Plugins")
  })

  it("remote + ok shows the numbers", () => {
    const out = allText(renderPanel(ui, entry(), panelState({ isLocal: false })))
    expect(out).toContain("42.3% / 65%")
    expect(out).not.toContain(t("state.remoteBody"))
  })

  it("stale entry shows a one-line notice with the message above the bar", () => {
    const node = renderPanel(ui, entry({ stale: true, message: "rpc.unavailable" }), panelState())
    const out = texts(node)
    const notice = out.findIndex((s) => s === t("state.stale", { message: "rpc.unavailable" }))
    expect(notice).toBeGreaterThanOrEqual(0)
    const pressure = out.indexOf("42.3% / 65%")
    expect(pressure).toBeGreaterThan(notice)
    expect(allText(renderPanel(ui, entry(), panelState()))).not.toContain("rpc.unavailable")
  })

  const refreshButton = (node: FakeNode) =>
    find(node, (n) => n.type === "iconButton" && n.props?.icon === "mc-refresh")

  it("refresh button is not disabled by a background fetch", () => {
    const [btn] = refreshButton(renderPanel(ui, entry({ loading: true }), panelState()))
    expect(btn.props!.disabled).toBeFalsy()
  })

  it("refresh button is disabled only while a user-started refresh is in flight", () => {
    const [btn] = refreshButton(renderPanel(ui, entry(), panelState({ refreshing: true })))
    expect(btn.props!.disabled).toBe(true)
  })

  it("refresh button is hidden in remote mode", () => {
    expect(refreshButton(renderPanel(ui, entry(), panelState({ isLocal: false })))).toHaveLength(0)
    expect(refreshButton(renderPanel(ui, unavailable(), panelState({ isLocal: false })))).toHaveLength(0)
    expect(refreshButton(renderPanel(ui, entry(), panelState()))).toHaveLength(1)
  })

  it("legend shows every category with tokens and share", () => {
    const out = texts(renderPanel(ui, entry(), panelState()))
    expect(out).toContain("Conversation")
    expect(out).toContain("30K (35%)")
  })
})

describe("minimal snapshot", () => {
  it("renders a minimal snapshot", () => {
    const required: SidebarSnapshot = {
      sessionId: "ses_A",
      usagePercentage: 1,
      inputTokens: 100,
      contextLimit: 1_000,
      executeThreshold: 65,
      systemPromptTokens: 0,
      docsTokens: 0,
      compartmentTokens: 0,
      factTokens: 0,
      memoryTokens: 0,
      profileTokens: 0,
      conversationTokens: 100,
      toolCallTokens: 0,
      toolDefinitionTokens: 0,
      compartmentCount: 0,
      memoryCount: 0,
      memoryBlockCount: 0,
      pendingOpsCount: 0,
      historianRunning: false,
      sessionNoteCount: 0,
      readySmartNoteCount: 0,
      lastTransformError: null,
      lastDreamerRunAt: null,
    }
    const e = entry({ snapshot: required })
    for (const dark of [true, false]) {
      for (const compact of [true, false]) {
        expect(() => renderHeader(ui, e, headerCtx({ dark, compact }))).not.toThrow()
        expect(() => renderPanel(ui, e, panelState({ dark, compact }))).not.toThrow()
      }
    }
    expect(() => renderHeader(ui, entry({ status: "idle", snapshot: null }), headerCtx())).not.toThrow()
    expect(() => renderPanel(ui, entry({ status: "loading", snapshot: null }), panelState())).not.toThrow()
  })

  it("tokenBar draws one segment per non-zero category", () => {
    const segs = buildBarSegments(buildTokenSegments(makeSnapshot(), "dark"))
    const node = tokenBar(ui, segs, { height: 6 })
    for (const seg of segs) expect(colors(node)).toContain(seg.color)
  })
})
