import type { RecompProgress, SidebarSnapshot, SnapshotRpcResult, SnapshotUnavailableReason } from "./types"

/** Identifies one Desktop session the window wants Magic Context data for. */
export interface SessionTarget {
  /** Desktop `session.key` (server + session id); the store's cache key. */
  key: string
  sessionId: string
  directory: string
  /** `session.server.local` — remote sessions never trigger IPC calls. */
  local: boolean
}

export type SessionEntryStatus = "idle" | "loading" | "ok" | "unavailable" | "remote"

export interface SessionSnapshotEntry {
  status: SessionEntryStatus
  snapshot: SidebarSnapshot | null
  /** Set when `status === "unavailable"`. */
  reason?: SnapshotUnavailableReason
  /** Human-readable detail for unavailable/transient errors. */
  message?: string
  /** True while showing a kept snapshot after an rpc_error; cleared by the next successful fetch. */
  stale: boolean
  /** True while a fetch for this session is in flight. */
  loading: boolean
  /** Epoch ms of the last applied response. */
  updatedAt: number | null
}

export interface SnapshotStoreOptions {
  fetcher: (input: { sessionId: string; directory: string }) => Promise<SnapshotRpcResult>
  /** Debounce for event-driven refreshes. Default 150ms. */
  debounceMs?: number
  /** Fast poll interval while a recomp/migration is active. Default 1200ms. */
  recompPollMs?: number
  /** Gentle background poll interval. Default 5000ms. */
  idlePollMs?: number
  /** Consecutive polls without an active phase before the fast poll gives up. Default 40. */
  maxAbsentPolls?: number
  /** Hard cap on fast polls per recomp run. Default 1500. */
  maxRecompPolls?: number
  /** Whether the window is visible; idle poll is skipped while hidden. */
  isVisible?: () => boolean
}

export interface RefreshOptions {
  /** Start a new fetch even if one is already in flight. */
  force?: boolean
}

export interface SnapshotStore {
  get(key: string): SessionSnapshotEntry
  /** Monotonic counter bumped on every entry change (for reactive adapters). */
  version(): number
  subscribe(listener: () => void): () => void
  /** Makes `target` the active session: immediate fetch, idle poll, recomp poll. */
  setActive(target: SessionTarget | null): void
  /** Immediate fetch. Without `force`, joins an in-flight fetch for the same session. */
  refresh(target: SessionTarget, options?: RefreshOptions): Promise<void>
  /** Debounced fetch for bursts of Desktop events. */
  scheduleRefresh(target: SessionTarget): void
  dispose(): void
}

const EMPTY_ENTRY: SessionSnapshotEntry = Object.freeze({
  status: "idle",
  snapshot: null,
  stale: false,
  loading: false,
  updatedAt: null,
}) as SessionSnapshotEntry

const REMOTE_ENTRY: SessionSnapshotEntry = Object.freeze({
  status: "remote",
  snapshot: null,
  stale: false,
  loading: false,
  updatedAt: null,
}) as SessionSnapshotEntry

const MAX_ENTRIES = 64

function isActivePhase(progress: RecompProgress | null | undefined): boolean {
  return progress?.phase === "recomp" || progress?.phase === "migration"
}

function isTerminalPhase(progress: RecompProgress | null | undefined): boolean {
  return progress?.phase === "done" || progress?.phase === "failed" || progress?.phase === "skipped"
}

function defaultIsVisible(): boolean {
  const doc = (globalThis as { document?: { visibilityState?: string } }).document
  return !doc || doc.visibilityState === undefined || doc.visibilityState === "visible"
}

interface RecompPollState {
  key: string
  timer: ReturnType<typeof setTimeout> | null
  absent: number
  polls: number
  /** Last known active progress, carried across transient absences. */
  carried: RecompProgress
}

export function createSnapshotStore(options: SnapshotStoreOptions): SnapshotStore {
  const debounceMs = options.debounceMs ?? 150
  const recompPollMs = options.recompPollMs ?? 1_200
  const idlePollMs = options.idlePollMs ?? 5_000
  const maxAbsentPolls = options.maxAbsentPolls ?? 40
  const maxRecompPolls = options.maxRecompPolls ?? 1_500
  const isVisible = options.isVisible ?? defaultIsVisible

  const entries = new Map<string, SessionSnapshotEntry>()
  const seqs = new Map<string, number>()
  const inflight = new Map<string, Promise<void>>()
  const debounceTimers = new Map<string, ReturnType<typeof setTimeout>>()
  const listeners = new Set<() => void>()

  let active: SessionTarget | null = null
  let idleTimer: ReturnType<typeof setTimeout> | null = null
  let recomp: RecompPollState | null = null
  /** Session whose current recomp run already hit `maxRecompPolls`. */
  let cappedKey: string | null = null
  let ver = 0
  let disposed = false

  function emit(): void {
    ver += 1
    for (const listener of [...listeners]) {
      try {
        listener()
      } catch {
        // listeners must not break the store
      }
    }
  }

  function setEntry(key: string, entry: SessionSnapshotEntry): void {
    entries.delete(key)
    entries.set(key, entry)
    while (entries.size > MAX_ENTRIES) {
      const oldest = entries.keys().next().value
      if (oldest === undefined || oldest === active?.key) break
      entries.delete(oldest)
    }
    emit()
  }

  function get(key: string): SessionSnapshotEntry {
    return entries.get(key) ?? EMPTY_ENTRY
  }

  function isActiveKey(key: string): boolean {
    return active !== null && active.key === key
  }

  // ---- idle poll -------------------------------------------------------

  function clearIdle(): void {
    if (idleTimer !== null) clearTimeout(idleTimer)
    idleTimer = null
  }

  /** (Re)arms the idle poll so it fires `idlePollMs` after the most recent fetch. */
  function armIdle(): void {
    clearIdle()
    if (disposed || !active || !active.local) return
    idleTimer = setTimeout(onIdleTick, idlePollMs)
  }

  function onIdleTick(): void {
    idleTimer = null
    if (disposed || !active || !active.local) return
    if (recomp || !isVisible()) {
      armIdle()
      return
    }
    void refresh(active)
  }

  // ---- recomp fast poll ------------------------------------------------

  function stopRecomp(): void {
    if (recomp?.timer != null) clearTimeout(recomp.timer)
    recomp = null
  }

  function startRecomp(key: string, progress: RecompProgress): void {
    if (recomp && recomp.key === key) {
      recomp.carried = progress
      recomp.absent = 0
      return
    }
    stopRecomp()
    recomp = { key, timer: null, absent: 0, polls: 0, carried: progress }
    scheduleRecompTick()
  }

  function scheduleRecompTick(): void {
    if (!recomp || disposed) return
    if (recomp.timer !== null) clearTimeout(recomp.timer)
    const state = recomp
    state.timer = setTimeout(() => {
      state.timer = null
      if (recomp !== state || disposed || !active || active.key !== state.key) return
      state.polls += 1
      void refresh(active, { force: true }).finally(() => {
        if (recomp !== state) return
        if (state.polls >= maxRecompPolls) {
          // Remember the cap until this run ends or the session changes, so idle
          // polls that still see an active phase do not restart the fast poll.
          cappedKey = state.key
          stopRecomp()
          armIdle()
          return
        }
        scheduleRecompTick()
      })
    }, recompPollMs)
  }

  /**
   * Applies fast-poll bookkeeping to a fresh "ok" snapshot and returns the
   * snapshot to store (with carried-forward progress during transient gaps).
   */
  function applyRecompOk(key: string, snapshot: SidebarSnapshot): SidebarSnapshot {
    const progress = snapshot.recompProgress
    if (isActivePhase(progress)) {
      if (isActiveKey(key) && cappedKey !== key) startRecomp(key, progress as RecompProgress)
      return snapshot
    }
    if (cappedKey === key) cappedKey = null // that run is over
    if (!recomp || recomp.key !== key) return snapshot
    if (isTerminalPhase(progress)) {
      stopRecomp()
      armIdle()
      return snapshot
    }
    // Transient absence: keep showing the last known active progress.
    recomp.absent += 1
    if (recomp.absent >= maxAbsentPolls) {
      stopRecomp()
      armIdle()
      return snapshot
    }
    return { ...snapshot, recompProgress: recomp.carried }
  }

  /** Transient failure during a fast poll counts as an absence. */
  function applyRecompFailure(key: string): void {
    if (!recomp || recomp.key !== key) return
    recomp.absent += 1
    if (recomp.absent >= maxAbsentPolls) {
      stopRecomp()
      armIdle()
    }
  }

  // ---- fetching ----------------------------------------------------------

  async function runFetch(target: SessionTarget, seq: number): Promise<void> {
    const { key } = target
    let result: SnapshotRpcResult | null = null
    let failure: string | null = null
    try {
      result = await options.fetcher({ sessionId: target.sessionId, directory: target.directory })
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error)
    }
    if (disposed || seqs.get(key) !== seq) return // superseded or disposed

    const prev = get(key)
    const now = Date.now()

    if (result && result.status === "ok") {
      // Guard against a bridge answer for a different session.
      if (result.snapshot.sessionId && result.snapshot.sessionId !== target.sessionId) {
        setEntry(key, { ...prev, loading: false, message: "Snapshot session mismatch" })
        return
      }
      const snapshot = applyRecompOk(key, result.snapshot)
      setEntry(key, { status: "ok", snapshot, stale: false, loading: false, updatedAt: now })
      return
    }

    if (recomp && recomp.key === key && prev.snapshot) {
      // During an active recomp keep the last good snapshot visible.
      applyRecompFailure(key)
      setEntry(key, {
        ...prev,
        loading: false,
        message: failure ?? (result && result.status === "unavailable" ? result.message : undefined),
      })
      return
    }

    if (result && result.status === "unavailable" && result.reason === "rpc_error" && prev.snapshot) {
      // Transient RPC failure (e.g. server part starting): keep the last good snapshot.
      setEntry(key, { ...prev, stale: true, loading: false, message: result.message })
      return
    }

    if (result && result.status === "unavailable") {
      setEntry(key, {
        status: "unavailable",
        snapshot: null,
        reason: result.reason,
        message: result.message,
        stale: false,
        loading: false,
        updatedAt: now,
      })
      return
    }

    // Rejected IPC call outside a recomp: keep a previous snapshot if we have one.
    if (prev.snapshot) {
      setEntry(key, { ...prev, stale: true, loading: false, message: failure ?? undefined })
    } else {
      setEntry(key, {
        status: "unavailable",
        snapshot: null,
        reason: "rpc_error",
        message: failure ?? "Unknown error",
        stale: false,
        loading: false,
        updatedAt: now,
      })
    }
  }

  function refresh(target: SessionTarget, opts: RefreshOptions = {}): Promise<void> {
    if (disposed) return Promise.resolve()
    if (!target.local) {
      if (entries.get(target.key) !== REMOTE_ENTRY) setEntry(target.key, REMOTE_ENTRY)
      return Promise.resolve()
    }
    const existing = inflight.get(target.key)
    if (existing && !opts.force) return existing

    const pendingDebounce = debounceTimers.get(target.key)
    if (pendingDebounce !== undefined) {
      clearTimeout(pendingDebounce)
      debounceTimers.delete(target.key)
    }

    const seq = (seqs.get(target.key) ?? 0) + 1
    seqs.set(target.key, seq)

    const prev = get(target.key)
    setEntry(target.key, {
      ...prev,
      status: prev.status === "idle" || prev.status === "remote" ? "loading" : prev.status,
      loading: true,
    })

    if (isActiveKey(target.key) && !recomp) armIdle()

    const promise = runFetch(target, seq).finally(() => {
      if (inflight.get(target.key) === promise) inflight.delete(target.key)
    })
    inflight.set(target.key, promise)
    return promise
  }

  function scheduleRefresh(target: SessionTarget): void {
    if (disposed || !target.local) {
      if (!disposed && !target.local && entries.get(target.key) !== REMOTE_ENTRY) {
        setEntry(target.key, REMOTE_ENTRY)
      }
      return
    }
    const existing = debounceTimers.get(target.key)
    if (existing !== undefined) clearTimeout(existing)
    debounceTimers.set(
      target.key,
      setTimeout(() => {
        debounceTimers.delete(target.key)
        // Force: an event-driven refresh must not join a fetch that started before the event.
        void refresh(target, { force: true })
      }, debounceMs),
    )
  }

  function setActive(target: SessionTarget | null): void {
    if (disposed) return
    const same =
      active !== null &&
      target !== null &&
      active.key === target.key &&
      active.directory === target.directory &&
      active.local === target.local
    if (same) return

    if (recomp && recomp.key !== target?.key) stopRecomp()
    if (cappedKey !== target?.key) cappedKey = null
    clearIdle()
    active = target
    if (!target) return
    if (!target.local) {
      setEntry(target.key, REMOTE_ENTRY)
      return
    }
    void refresh(target, { force: true })
  }

  function dispose(): void {
    disposed = true
    stopRecomp()
    clearIdle()
    for (const timer of debounceTimers.values()) clearTimeout(timer)
    debounceTimers.clear()
    inflight.clear()
    listeners.clear()
    active = null
  }

  return {
    get,
    version: () => ver,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    setActive,
    refresh,
    scheduleRefresh,
    dispose,
  }
}
