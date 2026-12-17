import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createSnapshotStore, shouldFetchForHeader } from "../src/core"
import type { SessionTarget } from "../src/core"

const target = (id: string): SessionTarget => ({ key: `/srv/proj|${id}`, sessionId: id, directory: "/srv/proj", local: true })

/** Mirrors the header-slot render in gui/init.js. */
function renderHeaderSlot(store: ReturnType<typeof createSnapshotStore>, t: SessionTarget) {
  if (shouldFetchForHeader(store.get(t.key))) store.scheduleRefresh(t)
  return store.get(t.key)
}

describe("header fetch for non-routed sessions", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it("an idle non-active key gets exactly one fetch, however often it renders", async () => {
    const fetcher = vi.fn(async () => ({ status: "unavailable" as const, reason: "not_running" as const, message: "x" }))
    const store = createSnapshotStore({ fetcher })
    const other = target("ses_other")
    store.setActive(target("ses_active"))
    await vi.advanceTimersByTimeAsync(0)
    fetcher.mockClear()

    renderHeaderSlot(store, other)
    renderHeaderSlot(store, other)
    renderHeaderSlot(store, other)
    await vi.advanceTimersByTimeAsync(500)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(fetcher).toHaveBeenCalledWith({ sessionId: "ses_other", directory: "/srv/proj" })

    renderHeaderSlot(store, other) // now unavailable, not idle
    await vi.advanceTimersByTimeAsync(500)
    expect(fetcher).toHaveBeenCalledTimes(1)
    store.dispose()
  })

  it("a loading or ok entry triggers no fetch", () => {
    const base = { snapshot: null, stale: false, loading: false, updatedAt: null }
    expect(shouldFetchForHeader({ ...base, status: "idle" })).toBe(true)
    for (const status of ["loading", "ok", "unavailable", "remote"] as const) {
      expect(shouldFetchForHeader({ ...base, status })).toBe(false)
    }
  })
})
