import type { Plugin } from "@opencode/plugin/gui"
import { MagicContextRpc } from "./contract"
import { MagicContextBridge, resolveStorageDirs } from "./rpc-bridge"
import type { SnapshotRpcResult } from "./types"

export const main: Plugin.MainSetup = (ctx) => {
  // Optional `"options": { "storageDir": "/abs/path" }` in the plugin's opencode.json entry,
  // for Magic Context stores moved with MAGIC_CONTEXT_STORAGE_DIR / XDG_DATA_HOME.
  const storageDirs = resolveStorageDirs({ option: ctx.options?.storageDir })
  const bridge = new MagicContextBridge({ storageDirs })
  ctx.log.write("info", "opencode-magic-context-gui main started", { storageDirs })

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
