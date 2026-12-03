export interface TailHygiene {
  u: number
  t: number
  severity: number
  evaluable: boolean
}

export type RecompKind = "recomp" | "upgrade" | "embed" | "wrapup"
export type RecompPhase = "recomp" | "migration" | "done" | "failed" | "skipped"

export interface RecompProgress {
  kind?: RecompKind
  phase: RecompPhase
  processedMessages: number
  totalMessages: number
  passCount: number
  compartmentsCreated: number
  message?: string
  note?: string
}

export interface DreamerProgress {
  task: string
  processed: number
  total: number
}

export interface DreamerBacklogEntry {
  pending: number
  total: number
}

export interface SidebarSnapshot {
  sessionId: string
  usagePercentage: number
  inputTokens: number
  contextLimit: number
  executeThreshold: number
  executeThresholdClamped?: boolean
  compaction_enabled?: boolean
  systemPromptTokens: number
  docsTokens: number
  compartmentTokens: number
  factTokens: number
  memoryTokens: number
  profileTokens: number
  conversationTokens: number
  toolCallTokens: number
  toolDefinitionTokens: number
  compartmentCount: number
  archivedCompartmentCount?: number
  memoryCount: number
  memoryBlockCount: number
  pendingOpsCount: number
  historianRunning: boolean
  sessionNoteCount: number
  readySmartNoteCount: number
  totalInputTokens?: number | null
  lastTransformError: string | null
  projectBindingWarning?: string
  hostLimitations?: string[]
  forkHistoryGap?: boolean
  tailHygiene?: TailHygiene
  recompProgress?: RecompProgress | null
  dreamerProgress?: DreamerProgress | null
  lastDreamerRunAt: number | null
  dreamerBacklog?: Record<string, DreamerBacklogEntry>
}

export type SnapshotUnavailableReason = "not_running" | "rpc_error"

export type SnapshotRpcResult =
  | { status: "ok"; snapshot: SidebarSnapshot }
  | { status: "unavailable"; reason: SnapshotUnavailableReason; message: string }
