import type { SnapshotRpcResult } from "./types"

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null
}

function isSnapshotResult(value: unknown): value is SnapshotRpcResult {
  if (!isObject(value)) return false
  if (value.status === "ok") return isObject(value.snapshot)
  if (value.status === "unavailable") return value.reason === "not_running" || value.reason === "rpc_error"
  return false
}

function rpcError(message: string): SnapshotRpcResult {
  return { status: "unavailable", reason: "rpc_error", message }
}

/** Maps the host's `Server.RpcAsync` reply to a `SnapshotRpcResult`. */
export function toSnapshotResult(res: {
  ok: boolean
  status: number
  json?: unknown
  error?: string
}): SnapshotRpcResult {
  const json = res.json
  if (!res.ok) {
    if (isObject(json) && json.type === "rpc.unavailable") return rpcError("server part starting")
    if (res.status === 0) return rpcError("server part not reachable")
    return rpcError(`HTTP ${res.status}: ${res.error ?? "request failed"}`)
  }
  const result = isObject(json) && "output" in json ? json.output : json
  return isSnapshotResult(result) ? result : rpcError("unexpected reply")
}
