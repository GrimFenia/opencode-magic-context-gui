import { describe, expect, it } from "vitest"
import {
  buildHeaderSummary,
  collectWarnings,
  recompView,
  resolveAvailability,
} from "../src/core/view-model"
import type { SessionSnapshotEntry } from "../src/core/snapshot-store"
import type { SidebarSnapshot } from "../src/core/types"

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

describe("resolveAvailability", () => {
  it("reports web before anything else", () => {
    expect(resolveAvailability({ platform: "web", local: true, entry: entry() })).toBe("web")
  })

  it("reports remote for non-local servers even when a stale snapshot exists", () => {
    expect(resolveAvailability({ platform: "desktop", local: false, entry: entry() })).toBe("remote")
  })

  it("maps store entry states", () => {
    const desktop = { platform: "desktop" as const, local: true }
    expect(resolveAvailability({ ...desktop, entry: entry({ status: "idle", snapshot: null }) })).toBe("loading")
    expect(resolveAvailability({ ...desktop, entry: entry({ status: "loading", snapshot: null }) })).toBe("loading")
    expect(
      resolveAvailability({
        ...desktop,
        entry: entry({ status: "unavailable", snapshot: null, reason: "not_running", message: "x" }),
      }),
    ).toBe("unavailable")
    expect(
      resolveAvailability({ ...desktop, entry: entry({ snapshot: makeSnapshot({ inputTokens: 0 }) }) }),
    ).toBe("empty")
    expect(resolveAvailability({ ...desktop, entry: entry() })).toBe("ready")
  })
})

describe("collectWarnings", () => {
  it("returns nothing for a clean snapshot", () => {
    expect(collectWarnings(makeSnapshot())).toEqual([])
    expect(collectWarnings(null)).toEqual([])
  })

  it("orders error first, then binding, host limitations (unknown keys raw) and fork gap", () => {
    const warnings = collectWarnings(
      makeSnapshot({
        lastTransformError: "boom",
        projectBindingWarning: "bound elsewhere",
        hostLimitations: ["some_future_key"],
        forkHistoryGap: true,
      }),
    )
    expect(warnings.map((w) => w.tone)).toEqual(["error", "warning", "warning", "warning"])
    expect(warnings[0].text).toBe("boom")
    expect(warnings[1].text).toBe("bound elsewhere")
    expect(warnings[2].text).toBe("some_future_key")
    expect(warnings[3].text).toContain("(MC-H09)")
  })
})

describe("buildHeaderSummary", () => {
  it("formats pressure, tokens and tone for Magic Context compaction", () => {
    const summary = buildHeaderSummary(makeSnapshot({ usagePercentage: 70.04, executeThresholdClamped: true }), "dark")
    expect(summary.pressureLabel).toBe("70.0% / 65%*")
    expect(summary.tokensLabel).toBe("85K/200K")
    expect(summary.tone).toBe("warning")
    expect(summary.segments.every((s) => s.tokens > 0)).toBe(true)
    expect(summary.empty).toBe(false)
  })

  it("uses inputTokens/contextLimit for native compaction", () => {
    const summary = buildHeaderSummary(
      makeSnapshot({ compaction_enabled: false, usagePercentage: 99, inputTokens: 50_000, contextLimit: 200_000 }),
      "light",
    )
    expect(summary.pressureLabel).toBe("25.0%")
    expect(summary.tone).toBe("accent")
  })

  it("reports empty bar and 0% when no tokens yet", () => {
    const summary = buildHeaderSummary(makeSnapshot({ inputTokens: 0 }), "dark")
    expect(summary.empty).toBe(true)
    expect(summary.pressureLabel).toBe("0%")
    expect(summary.segments).toEqual([])
  })

  it("flags activity and warning severity", () => {
    expect(buildHeaderSummary(makeSnapshot({ historianRunning: true }), "dark").activity).toBe(true)
    expect(buildHeaderSummary(makeSnapshot({ dreamerProgress: { task: "t", processed: 1, total: 2 } }), "dark").activity).toBe(true)
    expect(
      buildHeaderSummary(
        makeSnapshot({
          recompProgress: { phase: "recomp", processedMessages: 1, totalMessages: 4, passCount: 1, compartmentsCreated: 0 },
        }),
        "dark",
      ).activity,
    ).toBe(true)
    expect(buildHeaderSummary(makeSnapshot(), "dark").activity).toBe(false)
    expect(buildHeaderSummary(makeSnapshot({ lastTransformError: "x" }), "dark").alert).toBe("error")
    expect(buildHeaderSummary(makeSnapshot({ forkHistoryGap: true }), "dark").alert).toBe("warning")
    expect(buildHeaderSummary(makeSnapshot(), "dark").alert).toBe(null)
  })

  it("tooltip lists pressure and top categories", () => {
    const summary = buildHeaderSummary(makeSnapshot(), "dark")
    expect(summary.tooltip[0]).toContain("42.3% / 65%")
    expect(summary.tooltip.some((line) => line.startsWith("Conversation"))).toBe(true)
  })
})

describe("recompView", () => {
  it("maps kind to verb and active label with percent", () => {
    const view = recompView({
      kind: "embed",
      phase: "recomp",
      processedMessages: 10,
      totalMessages: 40,
      passCount: 1,
      compartmentsCreated: 2,
    })
    expect(view.verb).toBe("Embed")
    expect(view.activeLabel).toBe("embedding ⟳")
    expect(view.active).toBe(true)
    expect(view.percent).toBe(25)
  })

  it("detects paused failures as warnings", () => {
    const view = recompView({
      phase: "failed",
      processedMessages: 0,
      totalMessages: 0,
      passCount: 0,
      compartmentsCreated: 0,
      message: "## Magic Recomp — Paused\nWaiting   for\nhistorian",
    })
    expect(view.verb).toBe("Recomp")
    expect(view.statusLabel).toBe("Recomp paused")
    expect(view.statusTone).toBe("warning")
    expect(view.reason).toBe("Waiting for historian")
    expect(view.percent).toBe(0)
  })

  it("reports plain failures as errors and done as complete", () => {
    expect(
      recompView({ kind: "upgrade", phase: "failed", processedMessages: 1, totalMessages: 2, passCount: 1, compartmentsCreated: 0, message: "bad" })
        .statusTone,
    ).toBe("error")
    const done = recompView({ phase: "done", processedMessages: 4, totalMessages: 4, passCount: 2, compartmentsCreated: 3 })
    expect(done.active).toBe(false)
    expect(done.statusLabel).toBe("Recomp complete")
    expect(done.percent).toBe(100)
  })
})
