import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createSnapshotStore, type SessionTarget } from "../src/core/snapshot-store"
import type { SidebarSnapshot, SnapshotRpcResult } from "../src/core/types"

function makeSnapshot(overrides: Partial<SidebarSnapshot> = {}): SidebarSnapshot {
  return {
    sessionId: "ses_1",
    usagePercentage: 40,
    inputTokens: 80_000,
    contextLimit: 200_000,
    executeThreshold: 65,
    systemPromptTokens: 10_000,
    docsTokens: 0,
    compartmentTokens: 20_000,
    factTokens: 0,
    memoryTokens: 10_000,
    profileTokens: 0,
    conversationTokens: 20_000,
    toolCallTokens: 15_000,
    toolDefinitionTokens: 5_000,
    compartmentCount: 3,
    memoryCount: 12,
    memoryBlockCount: 4,
    pendingOpsCount: 0,
    historianRunning: false,
    sessionNoteCount: 0,
    readySmartNoteCount: 0,
    lastTransformError: null,
    lastDreamerRunAt: null,
    ...overrides,
  }
}

const TARGET_A: SessionTarget = {
  key: "sidecar\nses_A",
  sessionId: "ses_A",
  directory: "C:\\proj",
  local: true,
}

const TARGET_B: SessionTarget = {
  key: "sidecar\nses_B",
  sessionId: "ses_B",
  directory: "C:\\proj",
  local: true,
}

const TARGET_REMOTE: SessionTarget = {
  key: "https://remote\nses_R",
  sessionId: "ses_R",
  directory: "/srv/proj",
  local: false,
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe("createSnapshotStore", () => {
  async function runSequence(results: SnapshotRpcResult[]) {
    const fetcher = vi.fn(async () => results.shift() as SnapshotRpcResult)
    const store = createSnapshotStore({ fetcher, idlePollMs: 60_000 })
    return {
      store,
      next: () => store.refresh(TARGET_A, { force: true }),
    }
  }
  const OK_A = (): SnapshotRpcResult => ({ status: "ok", snapshot: makeSnapshot({ sessionId: "ses_A" }) })

  it("marks the kept snapshot stale on a transient 'server part starting'", async () => {
    const { store, next } = await runSequence([
      OK_A(),
      { status: "unavailable", reason: "rpc_error", message: "server part starting" },
    ])
    await next()
    expect(store.get(TARGET_A.key).stale).toBe(false)
    await next()
    const entry = store.get(TARGET_A.key)
    expect(entry.snapshot).not.toBeNull()
    expect(entry.stale).toBe(true)
    expect(entry.message).toBe("server part starting")
    store.dispose()
  })

  it("marks the kept snapshot stale on a persistent HTTP error and clears it on the next ok fetch", async () => {
    const { store, next } = await runSequence([
      OK_A(),
      { status: "unavailable", reason: "rpc_error", message: "HTTP 403: forbidden" },
      OK_A(),
    ])
    await next()
    await next()
    const stale = store.get(TARGET_A.key)
    expect(stale.snapshot).not.toBeNull()
    expect(stale.stale).toBe(true)
    expect(stale.message).toBe("HTTP 403: forbidden")
    await next()
    const fresh = store.get(TARGET_A.key)
    expect(fresh.stale).toBe(false)
    expect(fresh.message).toBeUndefined()
    expect(fresh.status).toBe("ok")
    store.dispose()
  })

  it("marks the kept snapshot stale when the fetcher rejects, and clears it on the next ok fetch", async () => {
    let call = 0
    const fetcher = vi.fn(async (): Promise<SnapshotRpcResult> => {
      call += 1
      if (call === 2) throw new Error("ipc exploded")
      return OK_A()
    })
    const store = createSnapshotStore({ fetcher, idlePollMs: 60_000 })
    await store.refresh(TARGET_A, { force: true })
    await store.refresh(TARGET_A, { force: true })
    const stale = store.get(TARGET_A.key)
    expect(stale.snapshot).not.toBeNull()
    expect(stale.stale).toBe(true)
    expect(stale.message).toBe("ipc exploded")
    await store.refresh(TARGET_A, { force: true })
    const fresh = store.get(TARGET_A.key)
    expect(fresh).toMatchObject({ stale: false, status: "ok" })
    expect(fresh.message).toBeUndefined()
    store.dispose()
  })

  it("is not stale when there is no kept snapshot, and not_running clears the snapshot", async () => {
    const { store, next } = await runSequence([
      { status: "unavailable", reason: "rpc_error", message: "HTTP 403: forbidden" },
      OK_A(),
      { status: "unavailable", reason: "not_running", message: "idle" },
    ])
    await next()
    expect(store.get(TARGET_A.key)).toMatchObject({ status: "unavailable", snapshot: null, stale: false })
    await next()
    await next()
    expect(store.get(TARGET_A.key)).toMatchObject({ status: "unavailable", snapshot: null, stale: false })
    store.dispose()
  })

  it("collapses debounced scheduleRefresh bursts into one fetch", async () => {
    const fetcher = vi.fn(async (): Promise<SnapshotRpcResult> => ({
      status: "ok",
      snapshot: makeSnapshot({ sessionId: "ses_A" }),
    }))
    const store = createSnapshotStore({ fetcher, debounceMs: 150, idlePollMs: 60_000 })

    store.scheduleRefresh(TARGET_A)
    store.scheduleRefresh(TARGET_A)
    store.scheduleRefresh(TARGET_A)
    expect(fetcher).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(150)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(store.get(TARGET_A.key).status).toBe("ok")

    store.dispose()
  })

  it("ignores stale superseded responses and avoids cross-session bleed", async () => {
    let resolveFirst!: (res: SnapshotRpcResult) => void
    let resolveSecond!: (res: SnapshotRpcResult) => void
    let call = 0
    const fetcher = vi.fn(
      ({ sessionId }: { sessionId: string }): Promise<SnapshotRpcResult> => {
        call += 1
        if (call === 1) {
          return new Promise((r) => {
            resolveFirst = r
          })
        }
        if (call === 2) {
          return new Promise((r) => {
            resolveSecond = r
          })
        }
        return Promise.resolve({
          status: "ok",
          snapshot: makeSnapshot({ sessionId, inputTokens: 99_000 }),
        })
      },
    )

    const store = createSnapshotStore({ fetcher, idlePollMs: 60_000 })

    const p1 = store.refresh(TARGET_A)
    const p2 = store.refresh(TARGET_A, { force: true })

    resolveSecond({ status: "ok", snapshot: makeSnapshot({ sessionId: "ses_A", inputTokens: 70_000 }) })
    await p2
    expect(store.get(TARGET_A.key).snapshot?.inputTokens).toBe(70_000)

    // Now resolve the older first request with stale data — must NOT overwrite 70_000
    resolveFirst({ status: "ok", snapshot: makeSnapshot({ sessionId: "ses_A", inputTokens: 11_000 }) })
    await p1
    expect(store.get(TARGET_A.key).snapshot?.inputTokens).toBe(70_000)

    // Switch to session B
    store.setActive(TARGET_B)
    await vi.advanceTimersByTimeAsync(0)
    expect(store.get(TARGET_B.key).snapshot?.inputTokens).toBe(99_000)
    expect(store.get(TARGET_A.key).snapshot?.inputTokens).toBe(70_000)

    store.dispose()
  })

  it("never calls fetcher for non-local remote sessions", async () => {
    const fetcher = vi.fn(async (): Promise<SnapshotRpcResult> => ({
      status: "ok",
      snapshot: makeSnapshot(),
    }))
    const store = createSnapshotStore({ fetcher, idlePollMs: 5_000 })

    store.setActive(TARGET_REMOTE)
    await store.refresh(TARGET_REMOTE)
    store.scheduleRefresh(TARGET_REMOTE)
    await vi.advanceTimersByTimeAsync(20_000)

    expect(fetcher).not.toHaveBeenCalled()
    store.dispose()
  })

  it("runs resilient 1.2s recomp fast poll, carries progress over transient nulls & rejections, and stops on terminal phase", async () => {
    const recompActive = {
      kind: "recomp" as const,
      phase: "recomp" as const,
      processedMessages: 10,
      totalMessages: 40,
      passCount: 1,
      compartmentsCreated: 2,
      note: "Pass 1…",
    }
    const recompDone = {
      kind: "recomp" as const,
      phase: "done" as const,
      processedMessages: 40,
      totalMessages: 40,
      passCount: 2,
      compartmentsCreated: 4,
    }

    const responses: Array<() => Promise<SnapshotRpcResult>> = [
      async () => ({ status: "ok", snapshot: makeSnapshot({ sessionId: "ses_A", recompProgress: recompActive }) }),
      // Transient null recompProgress (sticky cache / busy DB) -> must retain recompActive
      async () => ({ status: "ok", snapshot: makeSnapshot({ sessionId: "ses_A", recompProgress: null }) }),
      // Transient rejection -> poll loop must survive and keep going
      async () => {
        throw new Error("IPC busy")
      },
      // Terminal done -> updates and stops fast poll
      async () => ({ status: "ok", snapshot: makeSnapshot({ sessionId: "ses_A", recompProgress: recompDone }) }),
    ]
    let index = 0
    const fetcher = vi.fn(() => {
      const fn = responses[Math.min(index++, responses.length - 1)]
      return fn()
    })

    const store = createSnapshotStore({
      fetcher,
      recompPollMs: 1_200,
      idlePollMs: 60_000,
    })

    store.setActive(TARGET_A)
    await vi.advanceTimersByTimeAsync(0)
    expect(store.get(TARGET_A.key).snapshot?.recompProgress?.phase).toBe("recomp")

    // Tick 1 (1200ms): transient null -> carries forward active progress
    await vi.advanceTimersByTimeAsync(1_200)
    expect(store.get(TARGET_A.key).snapshot?.recompProgress?.phase).toBe("recomp")
    expect(store.get(TARGET_A.key).snapshot?.recompProgress?.processedMessages).toBe(10)

    // Tick 2 (1200ms): throws -> still keeps active progress & reschedules
    await vi.advanceTimersByTimeAsync(1_200)
    expect(store.get(TARGET_A.key).snapshot?.recompProgress?.phase).toBe("recomp")

    // Tick 3 (1200ms): terminal "done" -> stops fast poll
    await vi.advanceTimersByTimeAsync(1_200)
    expect(store.get(TARGET_A.key).snapshot?.recompProgress?.phase).toBe("done")
    expect(fetcher).toHaveBeenCalledTimes(4)

    // Another 5s passes -> no more fast polls (idlePollMs is 60s)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(fetcher).toHaveBeenCalledTimes(4)

    store.dispose()
  })

  it("stops fast poll after maxAbsentPolls consecutive missing phases", async () => {
    let call = 0
    const fetcher = vi.fn(async (): Promise<SnapshotRpcResult> => {
      call += 1
      if (call === 1) {
        return {
          status: "ok",
          snapshot: makeSnapshot({
            sessionId: "ses_A",
            recompProgress: {
              phase: "migration",
              processedMessages: 1,
              totalMessages: 2,
              passCount: 1,
              compartmentsCreated: 1,
            },
          }),
        }
      }
      return { status: "ok", snapshot: makeSnapshot({ sessionId: "ses_A", recompProgress: null }) }
    })

    const store = createSnapshotStore({
      fetcher,
      recompPollMs: 1_000,
      idlePollMs: 60_000,
      maxAbsentPolls: 3,
    })

    store.setActive(TARGET_A)
    await vi.advanceTimersByTimeAsync(0)
    expect(fetcher).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(10_000)
    // 1 initial + 3 absent polls = 4 total, then stops
    expect(fetcher).toHaveBeenCalledTimes(4)
    store.dispose()
  })

  it("scheduleRefresh starts a fresh fetch instead of joining an older in-flight one", async () => {
    let call = 0
    const fetcher = vi.fn((): Promise<SnapshotRpcResult> => {
      call += 1
      if (call === 1) return new Promise(() => {}) // started before the event; never settles
      return Promise.resolve({ status: "ok", snapshot: makeSnapshot({ sessionId: "ses_A", inputTokens: 55_000 }) })
    })
    const store = createSnapshotStore({ fetcher, debounceMs: 150, idlePollMs: 60_000 })

    void store.refresh(TARGET_A)
    store.scheduleRefresh(TARGET_A)
    await vi.advanceTimersByTimeAsync(150)

    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(store.get(TARGET_A.key).snapshot?.inputTokens).toBe(55_000)
    store.dispose()
  })

  it("maxRecompPolls caps the fast poll even when idle polls keep seeing an active phase", async () => {
    const fetcher = vi.fn(async (): Promise<SnapshotRpcResult> => ({
      status: "ok",
      snapshot: makeSnapshot({
        sessionId: "ses_A",
        recompProgress: { phase: "recomp", processedMessages: 1, totalMessages: 9, passCount: 1, compartmentsCreated: 0 },
      }),
    }))
    const store = createSnapshotStore({ fetcher, recompPollMs: 1_000, idlePollMs: 5_000, maxRecompPolls: 3 })

    store.setActive(TARGET_A)
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(3_000)
    expect(fetcher).toHaveBeenCalledTimes(4) // initial + 3 capped fast polls

    // Afterwards only the gentle 5s idle poll may run (at +5, +10, +15, +20s)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(fetcher).toHaveBeenCalledTimes(8)
    store.dispose()
  })

  it("runs gentle 5s idle poll only while visible and stops on dispose", async () => {
    let visible = true
    const fetcher = vi.fn(async (): Promise<SnapshotRpcResult> => ({
      status: "ok",
      snapshot: makeSnapshot({ sessionId: "ses_A" }),
    }))
    const store = createSnapshotStore({
      fetcher,
      idlePollMs: 5_000,
      isVisible: () => visible,
    })

    store.setActive(TARGET_A)
    await vi.advanceTimersByTimeAsync(0)
    expect(fetcher).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(5_000)
    expect(fetcher).toHaveBeenCalledTimes(2)

    visible = false
    await vi.advanceTimersByTimeAsync(10_000)
    expect(fetcher).toHaveBeenCalledTimes(2)

    visible = true
    await vi.advanceTimersByTimeAsync(5_000)
    expect(fetcher).toHaveBeenCalledTimes(3)

    store.dispose()
    await vi.advanceTimersByTimeAsync(15_000)
    expect(fetcher).toHaveBeenCalledTimes(3)
  })
})
