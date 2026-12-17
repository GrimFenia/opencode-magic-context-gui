import { describe, expect, it } from "vitest"
import { toSnapshotResult } from "../src/core/rpc-client"
import type { SidebarSnapshot } from "../src/core/types"

const S = { sessionId: "ses_1", usagePercentage: 10 } as unknown as SidebarSnapshot

describe("toSnapshotResult", () => {
  it("ok with a valid ok result passes through", () => {
    const json = { status: "ok", snapshot: S }
    expect(toSnapshotResult({ ok: true, status: 200, json })).toEqual(json)
  })

  it("ok with not_running passes through", () => {
    const json = { status: "unavailable", reason: "not_running", message: "idle" }
    expect(toSnapshotResult({ ok: true, status: 200, json })).toEqual(json)
  })

  it("non-2xx becomes rpc_error with status in message", () => {
    expect(toSnapshotResult({ ok: false, status: 403, error: "forbidden" })).toEqual({
      status: "unavailable",
      reason: "rpc_error",
      message: "HTTP 403: forbidden",
    })
  })

  it("status 0 becomes rpc_error 'server part not reachable'", () => {
    expect(toSnapshotResult({ ok: false, status: 0, error: "boom" })).toEqual({
      status: "unavailable",
      reason: "rpc_error",
      message: "server part not reachable",
    })
  })

  it("malformed json becomes rpc_error 'unexpected reply'", () => {
    for (const json of [{ foo: 1 }, undefined]) {
      expect(toSnapshotResult({ ok: true, status: 200, json })).toEqual({
        status: "unavailable",
        reason: "rpc_error",
        message: "unexpected reply",
      })
    }
  })

  it("unwraps { output }", () => {
    const inner = { status: "ok", snapshot: S }
    expect(toSnapshotResult({ ok: true, status: 200, json: { output: inner } })).toEqual(inner)
  })

  it("rpc.unavailable is transient", () => {
    expect(
      toSnapshotResult({ ok: false, status: 400, json: { type: "rpc.unavailable" } }),
    ).toEqual({ status: "unavailable", reason: "rpc_error", message: "server part starting" })
  })
})
