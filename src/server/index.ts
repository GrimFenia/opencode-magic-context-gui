import type { SnapshotRpcResult } from "../core/types"
import { MagicContextGuiRpc } from "./rpc-definition"
import { MagicContextBridge, resolveStorageDirs } from "./rpc-bridge"

type Bridge = Pick<MagicContextBridge, "getSidebarSnapshot" | "clear">

interface ServerCtx {
  options?: { storageDir?: string } | Record<string, unknown>
  location?: { directory: string }
  rpc: {
    register(
      definition: unknown,
      handlers: Record<string, (input: any, context?: unknown) => Promise<unknown>>,
    ): Promise<{ dispose(): unknown }>
  }
}

export function createServerPlugin(deps?: {
  makeBridge?: (opts: { storageDirs: string[] }) => Bridge
}) {
  const makeBridge = deps?.makeBridge ?? ((opts: { storageDirs: string[] }) => new MagicContextBridge(opts))
  return {
    id: "opencode-magic-context-gui" as const,
    async setup(ctx: ServerCtx): Promise<() => Promise<void>> {
      // Optional `"options": { "storageDir": "/abs/path" }` for moved Magic Context stores.
      const option = (ctx.options as { storageDir?: string } | undefined)?.storageDir
      const bridge = makeBridge({ storageDirs: resolveStorageDirs({ option }) })
      const registration = await ctx.rpc.register(MagicContextGuiRpc, {
        getSidebarSnapshot: async (input: { sessionId: string; directory: string }): Promise<SnapshotRpcResult> => {
          try {
            return await bridge.getSidebarSnapshot(input.sessionId, input.directory)
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error)
            return { status: "unavailable", reason: "rpc_error", message }
          }
        },
      })
      return async () => {
        await registration.dispose()
        bridge.clear()
      }
    },
  }
}

export default createServerPlugin()
