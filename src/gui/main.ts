import type { Plugin } from "@opencode/plugin/gui"
import { MagicContextRpc } from "./contract"
import { MagicContextBridge } from "./rpc-bridge"
import type { SnapshotRpcResult } from "./types"

export const main: Plugin.MainSetup = (ctx) => {
  const bridge = new MagicContextBridge()
  ctx.log.write("info", "opencode-magic-context-gui main started")

  const provider = ctx.provide(MagicContextRpc, {
    getSidebarSnapshot: async ({ sessionId, directory }): Promise<SnapshotRpcResult> => {
      try {
        return await bridge.getSidebarSnapshot(sessionId, directory)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        ctx.log.write("warn", "getSidebarSnapshot failed", { sessionId, message })
        return { status: "unavailable", reason: "rpc_error", message }
      }
    },
  })

  return () => {
    provider.dispose()
    bridge.clear()
  }
}
