import {
  compactTokens,
  formatThresholdPercent,
  pausedRecompReason,
  renderUserFacingFailure,
} from "./format"
import { buildBarSegments, buildTokenSegments, pressureTone, type PressureTone, type TokenSegment } from "./palette"
import type { SessionSnapshotEntry } from "./snapshot-store"
import type { RecompProgress, SidebarSnapshot } from "./types"

// ---- availability -----------------------------------------------------------

export type AvailabilityKind = "web" | "remote" | "loading" | "unavailable" | "empty" | "ready"

export function resolveAvailability(input: {
  platform: "web" | "desktop"
  local: boolean
  entry: SessionSnapshotEntry
}): AvailabilityKind {
  if (input.platform === "web") return "web"
  if (!input.local) return "remote"
  const { entry } = input
  if (entry.status === "unavailable") return "unavailable"
  if (!entry.snapshot) return entry.status === "remote" ? "remote" : "loading"
  return entry.snapshot.inputTokens > 0 ? "ready" : "empty"
}

// ---- warnings -----------------------------------------------------------------

export interface PanelWarning {
  tone: "error" | "warning"
  text: string
}

export function collectWarnings(snapshot: SidebarSnapshot | null | undefined): PanelWarning[] {
  if (!snapshot) return []
  const warnings: PanelWarning[] = []
  if (snapshot.lastTransformError) warnings.push({ tone: "error", text: snapshot.lastTransformError })
  if (snapshot.projectBindingWarning) warnings.push({ tone: "warning", text: snapshot.projectBindingWarning })
  for (const key of snapshot.hostLimitations ?? []) {
    if (typeof key === "string" && key) warnings.push({ tone: "warning", text: renderUserFacingFailure(key) })
  }
  if (snapshot.forkHistoryGap === true) {
    warnings.push({ tone: "warning", text: renderUserFacingFailure("fork_history_gap") })
  }
  return warnings
}

// ---- pressure / header ----------------------------------------------------------

export function pressureLabel(snapshot: SidebarSnapshot): string {
  if (snapshot.compaction_enabled === false) {
    if (snapshot.contextLimit <= 0) return "unknown"
    return `${((snapshot.inputTokens / snapshot.contextLimit) * 100).toFixed(1)}%`
  }
  const usage = Number.isFinite(snapshot.usagePercentage) ? snapshot.usagePercentage : 0
  const clamped = snapshot.executeThresholdClamped === true ? "*" : ""
  return `${usage.toFixed(1)}% / ${formatThresholdPercent(snapshot.executeThreshold)}%${clamped}`
}

export function tokensLabel(snapshot: SidebarSnapshot): string {
  return `${compactTokens(snapshot.inputTokens)}/${compactTokens(snapshot.contextLimit)}`
}

export function isRecompActive(progress: RecompProgress | null | undefined): boolean {
  return progress?.phase === "recomp" || progress?.phase === "migration"
}

export interface HeaderSummary {
  empty: boolean
  pressureLabel: string
  tokensLabel: string
  tone: PressureTone
  segments: TokenSegment[]
  /** Historian, Dreamer or Recomp running. */
  activity: boolean
  alert: "error" | "warning" | null
  tooltip: string[]
}

export function buildHeaderSummary(snapshot: SidebarSnapshot, mode: "dark" | "light"): HeaderSummary {
  const empty = !(snapshot.inputTokens > 0)
  const all = buildTokenSegments(snapshot, mode)
  const segments = empty ? [] : buildBarSegments(all)
  const warnings = collectWarnings(snapshot)
  const alert = warnings.some((w) => w.tone === "error") ? "error" : warnings.length > 0 ? "warning" : null
  const activity =
    snapshot.historianRunning === true || !!snapshot.dreamerProgress || isRecompActive(snapshot.recompProgress)
  const pressure = empty ? "0%" : pressureLabel(snapshot)

  const tooltip: string[] = []
  tooltip.push(
    snapshot.compaction_enabled === false
      ? `Context: ${pressure} · native compaction · ${tokensLabel(snapshot)}`
      : `Context: ${pressure} · ${tokensLabel(snapshot)}`,
  )
  const top = [...segments].sort((a, b) => b.tokens - a.tokens).slice(0, 4)
  for (const seg of top) tooltip.push(`${seg.label}: ${compactTokens(seg.tokens)} (${seg.pct}%)`)
  if (snapshot.compaction_enabled !== false) {
    tooltip.push(`Historian: ${snapshot.historianRunning ? "comparting ⟳" : "idle"}`)
  }
  if (snapshot.pendingOpsCount > 0) tooltip.push(`Queue: ${snapshot.pendingOpsCount} pending`)
  if (warnings.length > 0) tooltip.push(`${warnings.length} warning${warnings.length === 1 ? "" : "s"}`)

  return {
    empty,
    pressureLabel: pressure,
    tokensLabel: tokensLabel(snapshot),
    tone: pressureTone(snapshot),
    segments,
    activity,
    alert,
    tooltip,
  }
}

// ---- recomp progress --------------------------------------------------------------

export interface RecompView {
  verb: "Recomp" | "Upgrade" | "Embed" | "Wrapup"
  activeLabel: string
  active: boolean
  percent: number
  statusLabel: string
  statusTone: "accent" | "warning" | "error" | "muted"
  reason: string | null
}

export function recompView(progress: RecompProgress): RecompView {
  const verb =
    progress.kind === "upgrade"
      ? "Upgrade"
      : progress.kind === "embed"
        ? "Embed"
        : progress.kind === "wrapup"
          ? "Wrapup"
          : "Recomp"
  const activeLabel =
    progress.kind === "upgrade"
      ? "upgrading ⟳"
      : progress.kind === "embed"
        ? "embedding ⟳"
        : progress.kind === "wrapup"
          ? "wrapping ⟳"
          : "comparting ⟳"
  const active = isRecompActive(progress)
  const total = Number.isFinite(progress.totalMessages) ? progress.totalMessages : 0
  const processed = Number.isFinite(progress.processedMessages) ? progress.processedMessages : 0
  let percent = total > 0 ? Math.max(0, Math.min(100, Math.round((processed / total) * 100))) : 0
  if (progress.phase === "done") percent = 100

  let statusLabel = activeLabel
  let statusTone: RecompView["statusTone"] = "warning"
  let reason: string | null = null

  if (progress.phase === "done") {
    statusLabel = `${verb} complete`
    statusTone = "accent"
  } else if (progress.phase === "skipped") {
    statusLabel = `${verb} skipped`
    statusTone = "muted"
    reason = progress.message?.trim() || null
  } else if (progress.phase === "failed") {
    const paused = pausedRecompReason(progress.message)
    if (paused !== null) {
      statusLabel = `${verb} paused`
      statusTone = "warning"
      reason = paused || null
    } else {
      statusLabel = `${verb} failed`
      statusTone = "error"
      reason = progress.message?.trim() || null
    }
  }

  return { verb, activeLabel, active, percent, statusLabel, statusTone, reason }
}
