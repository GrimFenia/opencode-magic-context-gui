import { describe, expect, it } from "vitest"
import { Schema } from "effect"
import { MagicContextRpc, SnapshotRpcResultSchema } from "../src/gui/contract"

describe("MagicContextRpc contract", () => {
  it("exposes the plugin-prefixed IPC id", () => {
    expect(MagicContextRpc.id).toBe("opencode-magic-context-gui.rpc")
  })

  it("round-trips a full ok SidebarSnapshot result and an unavailable result", () => {
    const decode = Schema.decodeUnknownSync(SnapshotRpcResultSchema)
    const ok = decode({
      status: "ok",
      snapshot: {
        sessionId: "ses_1",
        usagePercentage: 42.3,
        inputTokens: 85000,
        contextLimit: 200000,
        executeThreshold: 65,
        systemPromptTokens: 12000,
        docsTokens: 0,
        compartmentTokens: 18000,
        factTokens: 0,
        memoryTokens: 6000,
        profileTokens: 0,
        conversationTokens: 24000,
        toolCallTokens: 20000,
        toolDefinitionTokens: 5000,
        compartmentCount: 4,
        memoryCount: 48,
        memoryBlockCount: 12,
        pendingOpsCount: 2,
        historianRunning: false,
        sessionNoteCount: 3,
        readySmartNoteCount: 1,
        totalInputTokens: 120000,
        lastTransformError: null,
        lastDreamerRunAt: 1700000000000,
        tailHygiene: { u: 8000, t: 44000, severity: 0.182, evaluable: true },
        dreamerBacklog: { consolidation: { pending: 2, total: 10 } },
      },
    })
    expect(ok.status).toBe("ok")

    const unavail = decode({
      status: "unavailable",
      reason: "not_running",
      message: "No server found",
    })
    expect(unavail).toEqual({
      status: "unavailable",
      reason: "not_running",
      message: "No server found",
    })
  })
})
