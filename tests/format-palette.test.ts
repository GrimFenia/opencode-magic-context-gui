import { describe, expect, it } from "vitest"
import {
  compactTokens,
  compactionOffSidebarRows,
  formatThresholdPercent,
  hygieneValue,
  nativeCompactionContextLabel,
  pausedRecompReason,
  relativeTime,
  renderUserFacingFailure,
} from "../src/core/format"
import {
  CATEGORY_COLORS,
  LIGHT_LABEL_COLORS,
  buildBarSegments,
  buildTokenSegments,
  pressureTone,
} from "../src/core/palette"
import type { SidebarSnapshot } from "../src/core/types"

function makeSnapshot(overrides: Partial<SidebarSnapshot> = {}): SidebarSnapshot {
  return {
    sessionId: "ses_1",
    usagePercentage: 42.3,
    inputTokens: 100_000,
    contextLimit: 200_000,
    executeThreshold: 65,
    systemPromptTokens: 10_000,
    docsTokens: 5_000,
    compartmentTokens: 15_000,
    factTokens: 5_000,
    memoryTokens: 10_000,
    profileTokens: 5_000,
    conversationTokens: 20_000,
    toolCallTokens: 20_000,
    toolDefinitionTokens: 10_000,
    compartmentCount: 4,
    memoryCount: 48,
    memoryBlockCount: 12,
    pendingOpsCount: 2,
    historianRunning: false,
    sessionNoteCount: 3,
    readySmartNoteCount: 1,
    totalInputTokens: 150_000,
    lastTransformError: null,
    lastDreamerRunAt: null,
    ...overrides,
  }
}

describe("format helpers", () => {
  it("formats compactTokens matching Magic Context TUI", () => {
    expect(compactTokens(0)).toBe("0")
    expect(compactTokens(522.4)).toBe("522")
    expect(compactTokens(1_000)).toBe("1K")
    expect(compactTokens(85_400)).toBe("85K")
    expect(compactTokens(1_500_000)).toBe("1.5M")
  })

  it("formats executeThreshold percentages cleanly", () => {
    expect(formatThresholdPercent(65)).toBe("65")
    expect(formatThresholdPercent(65.03)).toBe("65")
    expect(formatThresholdPercent(14.099)).toBe("14.1")
    expect(formatThresholdPercent(undefined)).toBe("—")
    expect(formatThresholdPercent(null)).toBe("—")
    expect(formatThresholdPercent(Number.NaN)).toBe("—")
  })

  it("formats tail hygiene from 0..1 severity fraction and token counts", () => {
    expect(hygieneValue({ severity: 0.182, u: 8_000, t: 44_000 })).toBe("18.2% · 8K/44K")
  })

  it("formats relativeTime across seconds, minutes, hours, and days", () => {
    const now = 1_700_000_000_000
    expect(relativeTime(now - 30_000, now)).toBe("just now")
    expect(relativeTime(now - 5 * 60_000, now)).toBe("5m ago")
    expect(relativeTime(now - 3 * 3_600_000, now)).toBe("3h ago")
    expect(relativeTime(now - 2 * 86_400_000, now)).toBe("2d ago")
  })

  it("extracts pausedRecompReason only from Magic Recomp paused heading", () => {
    expect(pausedRecompReason("## Magic Recomp — Paused\nQuota\n  exceeded")).toBe("Quota exceeded")
    expect(pausedRecompReason("ordinary failure")).toBeNull()
    expect(pausedRecompReason(undefined)).toBeNull()
  })

  it("formats nativeCompactionContextLabel and compactionOffSidebarRows", () => {
    expect(nativeCompactionContextLabel({ inputTokens: 50_000, contextLimit: 0 })).toBe(
      "Context: unknown · native compaction",
    )
    expect(nativeCompactionContextLabel({ inputTokens: 50_000, contextLimit: 200_000 })).toBe(
      "Context: 25.0% · native compaction",
    )

    expect(
      compactionOffSidebarRows({ memoryCount: 10, sessionNoteCount: 2, archivedCompartmentCount: 0 }),
    ).toEqual([
      { label: "Memories", value: "10" },
      { label: "Notes", value: "2" },
    ])

    expect(
      compactionOffSidebarRows({ memoryCount: 10, sessionNoteCount: 2, archivedCompartmentCount: 3 }),
    ).toEqual([
      { label: "Memories", value: "10" },
      { label: "Notes", value: "2" },
      { label: "Archived compartments", value: "3" },
    ])
  })

  it("renders known Magic Context failure codes and falls back safely for unknown keys", () => {
    expect(renderUserFacingFailure("fork_history_gap")).toBe(
      "This fork's saved history has a gap. Run /ctx-recomp to rebuild its history. (MC-H09)",
    )
    expect(renderUserFacingFailure("future_unknown_limitation")).toBe("future_unknown_limitation")
  })
})

describe("palette and token segments", () => {
  it("computes pressureTone for Magic Context vs native compaction", () => {
    expect(pressureTone({ compaction_enabled: false, usagePercentage: 95 })).toBe("accent")
    expect(pressureTone({ compaction_enabled: true, usagePercentage: 64.9 })).toBe("accent")
    expect(pressureTone({ compaction_enabled: true, usagePercentage: 65 })).toBe("warning")
    expect(pressureTone({ compaction_enabled: true, usagePercentage: 79.9 })).toBe("warning")
    expect(pressureTone({ compaction_enabled: true, usagePercentage: 80 })).toBe("error")
  })

  it("builds all 9 categories in TUI order with exact dark/light colors and percentages", () => {
    const snap = makeSnapshot()
    const dark = buildTokenSegments(snap, "dark")
    expect(dark.map((s) => s.key)).toEqual([
      "sys",
      "docs",
      "comp",
      "fact",
      "mem",
      "profile",
      "conv",
      "tool-calls",
      "tool-defs",
    ])
    expect(dark.map((s) => s.color)).toEqual([
      "#c084fc",
      "#22d3ee",
      "#60a5fa",
      "#fbbf24",
      "#34d399",
      "#a3e635",
      "#f87171",
      "#fb923c",
      "#f472b6",
    ])
    expect(dark.every((s) => s.labelColor === CATEGORY_COLORS[s.key])).toBe(true)
    expect(dark.find((s) => s.key === "conv")?.pct).toBe("20")

    const light = buildTokenSegments(snap, "light")
    expect(light.every((s) => s.color === CATEGORY_COLORS[s.key])).toBe(true)
    expect(light.every((s) => s.labelColor === LIGHT_LABEL_COLORS[s.key])).toBe(true)
  })

  it("keeps Conversation at 0 in legend segments while excluding 0-token segments from bar", () => {
    const snap = makeSnapshot({
      docsTokens: 0,
      factTokens: 0,
      profileTokens: 0,
      conversationTokens: 0,
      inputTokens: 50_000,
    })
    const segments = buildTokenSegments(snap, "dark")
    expect(segments.some((s) => s.key === "conv" && s.tokens === 0 && s.pct === "0")).toBe(true)
    expect(segments.some((s) => s.key === "docs")).toBe(false)

    const bar = buildBarSegments(segments)
    expect(bar.some((s) => s.key === "conv")).toBe(false)
    expect(bar.every((s) => s.tokens > 0)).toBe(true)
  })
})
