import type { SidebarSnapshot } from "./types"

export type CategoryKey =
  | "sys"
  | "docs"
  | "comp"
  | "fact"
  | "mem"
  | "profile"
  | "conv"
  | "tool-calls"
  | "tool-defs"

export type PressureTone = "accent" | "warning" | "error"

export interface TokenSegment {
  key: CategoryKey
  label: string
  tokens: number
  color: string
  labelColor: string
  pct: string
}

export const CATEGORY_COLORS: Readonly<Record<CategoryKey, string>> = {
  sys: "#c084fc",
  docs: "#22d3ee",
  comp: "#60a5fa",
  fact: "#fbbf24",
  mem: "#34d399",
  profile: "#a3e635",
  conv: "#f87171",
  "tool-calls": "#fb923c",
  "tool-defs": "#f472b6",
}

export const LIGHT_LABEL_COLORS: Readonly<Record<CategoryKey, string>> = {
  sys: "#7e22ce",
  docs: "#0e7490",
  comp: "#1d4ed8",
  fact: "#b45309",
  mem: "#047857",
  profile: "#4d7c0f",
  conv: "#b91c1c",
  "tool-calls": "#c2410c",
  "tool-defs": "#be185d",
}

export function pressureTone(
  snapshot: Pick<SidebarSnapshot, "compaction_enabled" | "usagePercentage">,
): PressureTone {
  if (snapshot.compaction_enabled === false) return "accent"
  const usage = snapshot.usagePercentage ?? 0
  if (usage >= 80) return "error"
  if (usage >= 65) return "warning"
  return "accent"
}

export function buildTokenSegments(
  snapshot: SidebarSnapshot | null,
  mode: "dark" | "light",
): TokenSegment[] {
  if (!snapshot) return []
  const total = snapshot.inputTokens || 1
  const labelPalette = mode === "light" ? LIGHT_LABEL_COLORS : CATEGORY_COLORS
  const result: TokenSegment[] = []

  const push = (key: CategoryKey, label: string, tokens: number, includeZero = false) => {
    if (!includeZero && !(tokens > 0)) return
    const safeTokens = Number.isFinite(tokens) && tokens > 0 ? tokens : 0
    result.push({
      key,
      label,
      tokens: safeTokens,
      color: CATEGORY_COLORS[key],
      labelColor: labelPalette[key],
      pct: ((safeTokens / total) * 100).toFixed(0),
    })
  }

  push("sys", "System", snapshot.systemPromptTokens)
  push("docs", "Docs", snapshot.docsTokens)
  push("comp", "Compartments", snapshot.compartmentTokens)
  push("fact", "Facts", snapshot.factTokens)
  push("mem", "Memories", snapshot.memoryTokens)
  push("profile", "User Profile", snapshot.profileTokens)
  push("conv", "Conversation", snapshot.conversationTokens, true)
  push("tool-calls", "Tool Calls", snapshot.toolCallTokens)
  push("tool-defs", "Tool Defs", snapshot.toolDefinitionTokens)

  return result
}

export function buildBarSegments(segments: readonly TokenSegment[]): TokenSegment[] {
  return segments.filter((seg) => seg.tokens > 0)
}
