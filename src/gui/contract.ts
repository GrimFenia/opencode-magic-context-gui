import { Schema } from "effect"
import { Ipc } from "@opencode/plugin/gui"

export const TailHygieneSchema = Schema.Struct({
  u: Schema.Number,
  t: Schema.Number,
  severity: Schema.Number,
  evaluable: Schema.Boolean,
})

export const RecompProgressSchema = Schema.Struct({
  kind: Schema.optional(Schema.Literals(["recomp", "upgrade", "embed", "wrapup"])),
  phase: Schema.Literals(["recomp", "migration", "done", "failed", "skipped"]),
  processedMessages: Schema.Number,
  totalMessages: Schema.Number,
  passCount: Schema.Number,
  compartmentsCreated: Schema.Number,
  message: Schema.optional(Schema.String),
  note: Schema.optional(Schema.String),
})

export const DreamerProgressSchema = Schema.Struct({
  task: Schema.String,
  processed: Schema.Number,
  total: Schema.Number,
})

export const DreamerBacklogEntrySchema = Schema.Struct({
  pending: Schema.Number,
  total: Schema.Number,
})

export const SidebarSnapshotSchema = Schema.Struct({
  sessionId: Schema.String,
  usagePercentage: Schema.Number,
  inputTokens: Schema.Number,
  contextLimit: Schema.Number,
  executeThreshold: Schema.Number,
  executeThresholdClamped: Schema.optional(Schema.Boolean),
  compaction_enabled: Schema.optional(Schema.Boolean),
  systemPromptTokens: Schema.Number,
  docsTokens: Schema.Number,
  compartmentTokens: Schema.Number,
  factTokens: Schema.Number,
  memoryTokens: Schema.Number,
  profileTokens: Schema.Number,
  conversationTokens: Schema.Number,
  toolCallTokens: Schema.Number,
  toolDefinitionTokens: Schema.Number,
  compartmentCount: Schema.Number,
  archivedCompartmentCount: Schema.optional(Schema.Number),
  memoryCount: Schema.Number,
  memoryBlockCount: Schema.Number,
  pendingOpsCount: Schema.Number,
  historianRunning: Schema.Boolean,
  sessionNoteCount: Schema.Number,
  readySmartNoteCount: Schema.Number,
  totalInputTokens: Schema.optional(Schema.NullOr(Schema.Number)),
  lastTransformError: Schema.NullOr(Schema.String),
  projectBindingWarning: Schema.optional(Schema.String),
  hostLimitations: Schema.optional(Schema.Array(Schema.String)),
  forkHistoryGap: Schema.optional(Schema.Boolean),
  tailHygiene: Schema.optional(TailHygieneSchema),
  recompProgress: Schema.optional(Schema.NullOr(RecompProgressSchema)),
  dreamerProgress: Schema.optional(Schema.NullOr(DreamerProgressSchema)),
  lastDreamerRunAt: Schema.NullOr(Schema.Number),
  dreamerBacklog: Schema.optional(Schema.Record(Schema.String, DreamerBacklogEntrySchema)),
})

export const SnapshotRpcResultSchema = Schema.Union([
  Schema.Struct({
    status: Schema.Literal("ok"),
    snapshot: SidebarSnapshotSchema,
  }),
  Schema.Struct({
    status: Schema.Literal("unavailable"),
    reason: Schema.Literals(["not_running", "rpc_error"]),
    message: Schema.String,
  }),
])

export const MagicContextRpc = Ipc.define({
  id: "opencode-magic-context-gui.rpc",
  methods: {
    getSidebarSnapshot: {
      input: Schema.Struct({
        sessionId: Schema.String,
        directory: Schema.String,
      }),
      output: SnapshotRpcResultSchema,
    },
  },
})
