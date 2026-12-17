import { createHash } from "node:crypto"
import { readdirSync, readFileSync, realpathSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import type {
  DreamerBacklogEntry,
  DreamerProgress,
  RecompKind,
  RecompPhase,
  RecompProgress,
  SidebarSnapshot,
  SnapshotRpcResult,
  TailHygiene,
} from "../core/types"

const DEFAULT_HEALTH_TIMEOUT_MS = 800
const DEFAULT_RPC_TIMEOUT_MS = 3_000
const DEFAULT_STICKY_TTL_MS = 5 * 60 * 1_000
const MAX_SESSION_ENDPOINTS = 64
const MAX_STICKY_ENTRIES = 100

const VALID_RECOMP_KINDS = new Set<RecompKind>(["recomp", "upgrade", "embed", "wrapup"])
const VALID_RECOMP_PHASES = new Set<RecompPhase>(["recomp", "migration", "done", "failed", "skipped"])

export interface RpcPortRecord {
  port: number
  pid: number
  started_at: number
  token?: string
  instance_id?: string
}

interface CachedEndpoint {
  record: RpcPortRecord
  ownerConfirmed: boolean
}

interface CachedSnapshot {
  snapshot: SidebarSnapshot
  cachedAt: number
}

export interface MagicContextBridgeOptions {
  storageDir?: string
  /** Directories searched in order; overrides `storageDir`. */
  storageDirs?: string[]
  healthTimeoutMs?: number
  rpcTimeoutMs?: number
  stickyTtlMs?: number
  now?: () => number
  realpathFn?: (p: string) => string
}

export function resolveStorageDir(
  env: NodeJS.ProcessEnv = process.env,
  homeDir: string = os.homedir(),
): string {
  const explicit = env.MAGIC_CONTEXT_STORAGE_DIR?.trim()
  if (explicit && path.isAbsolute(explicit)) {
    return explicit
  }
  const xdgDataHome = env.XDG_DATA_HOME?.trim()
  if (xdgDataHome) {
    return path.join(xdgDataHome, "cortexkit", "magic-context")
  }
  return path.join(homeDir, ".local", "share", "cortexkit", "magic-context")
}

/**
 * Ordered, de-duplicated storage directories to search for RPC port files:
 * 1. the plugin's `storageDir` option (absolute paths only),
 * 2. what Magic Context itself would resolve from this process's environment,
 * 3. the platform default (`~/.local/share/cortexkit/magic-context`).
 * Desktop's main process may not see the environment the OpenCode server runs with
 * (e.g. apps launched from the macOS Dock don't read shell profiles), so the default
 * is always tried as a fallback, and the option covers fully custom locations.
 */
export function resolveStorageDirs(input: {
  option?: unknown
  env?: NodeJS.ProcessEnv
  homeDir?: string
} = {}): string[] {
  const env = input.env ?? process.env
  const homeDir = input.homeDir ?? os.homedir()
  const candidates: string[] = []
  if (typeof input.option === "string") {
    const option = input.option.trim()
    if (option && path.isAbsolute(option)) candidates.push(option)
  }
  candidates.push(resolveStorageDir(env, homeDir))
  candidates.push(path.join(homeDir, ".local", "share", "cortexkit", "magic-context"))
  const seen = new Set<string>()
  return candidates.filter((dir) => {
    const key = path.resolve(dir)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function projectDirectoryKey(directory: string): string {
  const slashed = directory
    .replaceAll("\\", "/")
    .replace(/^\/\/\?\/UNC\//i, "//")
    .replace(/^\/\/\?\//, "")
  if (/^[a-z]:\//i.test(slashed) || slashed.startsWith("//")) {
    return path.win32.normalize(slashed).replaceAll("\\", "/").replace(/\/$/, "").toLowerCase()
  }
  return path.resolve(directory)
}

export function canonicalProjectDirectory(
  directory: string,
  realpathFn: (p: string) => string = (p) => realpathSync.native(p),
): string {
  let resolved = directory
  try {
    resolved = realpathFn(directory)
  } catch {
    // Keep original spelling when path does not exist locally
  }
  return projectDirectoryKey(resolved)
}

export function projectHash(
  directory: string,
  realpathFn?: (p: string) => string,
): string {
  return createHash("sha256")
    .update(canonicalProjectDirectory(directory, realpathFn))
    .digest("hex")
    .slice(0, 16)
}

export function legacyProjectHash(directory: string): string {
  const normalized = directory.replace(/\/+$/, "")
  return createHash("sha256").update(normalized).digest("hex").slice(0, 16)
}

function isValidPort(port: number): boolean {
  return Number.isInteger(port) && port > 0 && port <= 65535
}

export function parseRpcPortFile(content: string): RpcPortRecord | null {
  const trimmed = content.trim()
  if (!trimmed) return null

  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as Partial<RpcPortRecord>
      const port = Number(parsed.port)
      const pid = Number(parsed.pid)
      const startedAt = Number(parsed.started_at)
      if (!isValidPort(port) || !Number.isInteger(pid) || pid <= 0) return null
      return {
        port,
        pid,
        started_at: Number.isFinite(startedAt) ? startedAt : 0,
        ...(typeof parsed.token === "string" && parsed.token.length > 0 ? { token: parsed.token } : {}),
        ...(typeof parsed.instance_id === "string" && parsed.instance_id.length > 0
          ? { instance_id: parsed.instance_id }
          : {}),
      }
    } catch {
      return null
    }
  }

  if (!/^\d+$/.test(trimmed)) return null
  const port = Number.parseInt(trimmed, 10)
  if (!isValidPort(port)) return null
  return { port, pid: 0, started_at: 0 }
}

function finiteNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback
}

function optionalFiniteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined
}

function normalizeTailHygiene(raw: unknown): TailHygiene | undefined {
  if (!raw || typeof raw !== "object") return undefined
  const rec = raw as Record<string, unknown>
  if (
    typeof rec.u !== "number" ||
    !Number.isFinite(rec.u) ||
    typeof rec.t !== "number" ||
    !Number.isFinite(rec.t) ||
    typeof rec.severity !== "number" ||
    !Number.isFinite(rec.severity) ||
    typeof rec.evaluable !== "boolean"
  ) {
    return undefined
  }
  return { u: rec.u, t: rec.t, severity: rec.severity, evaluable: rec.evaluable }
}

function normalizeRecompProgress(raw: unknown): RecompProgress | null | undefined {
  if (raw === null) return null
  if (!raw || typeof raw !== "object") return undefined
  const rec = raw as Record<string, unknown>
  if (typeof rec.phase !== "string" || !VALID_RECOMP_PHASES.has(rec.phase as RecompPhase)) {
    return undefined
  }
  const kind =
    typeof rec.kind === "string" && VALID_RECOMP_KINDS.has(rec.kind as RecompKind)
      ? (rec.kind as RecompKind)
      : undefined
  return {
    ...(kind ? { kind } : {}),
    phase: rec.phase as RecompPhase,
    processedMessages: finiteNumber(rec.processedMessages, 0),
    totalMessages: finiteNumber(rec.totalMessages, 0),
    passCount: finiteNumber(rec.passCount, 0),
    compartmentsCreated: finiteNumber(rec.compartmentsCreated, 0),
    ...(typeof rec.message === "string" ? { message: rec.message } : {}),
    ...(typeof rec.note === "string" ? { note: rec.note } : {}),
  }
}

function normalizeDreamerProgress(raw: unknown): DreamerProgress | null | undefined {
  if (raw === null) return null
  if (!raw || typeof raw !== "object") return undefined
  const rec = raw as Record<string, unknown>
  if (
    typeof rec.task !== "string" ||
    typeof rec.processed !== "number" ||
    !Number.isFinite(rec.processed) ||
    typeof rec.total !== "number" ||
    !Number.isFinite(rec.total)
  ) {
    return undefined
  }
  return { task: rec.task, processed: rec.processed, total: rec.total }
}

function normalizeDreamerBacklog(
  raw: unknown,
): Record<string, DreamerBacklogEntry> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined
  const out: Record<string, DreamerBacklogEntry> = {}
  let count = 0
  for (const [task, entry] of Object.entries(raw as Record<string, unknown>)) {
    if (!entry || typeof entry !== "object") continue
    const rec = entry as Record<string, unknown>
    if (
      typeof rec.pending === "number" &&
      Number.isFinite(rec.pending) &&
      typeof rec.total === "number" &&
      Number.isFinite(rec.total)
    ) {
      out[task] = { pending: rec.pending, total: rec.total }
      count += 1
    }
  }
  return count > 0 ? out : undefined
}

export function normalizeSnapshot(
  raw: unknown,
  fallbackSessionId: string,
): SidebarSnapshot | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const rec = raw as Record<string, unknown>
  if (typeof rec.error === "string" && rec.error.length > 0) return null

  const sessionId =
    typeof rec.sessionId === "string" && rec.sessionId.length > 0
      ? rec.sessionId
      : fallbackSessionId
  const executeThreshold = finiteNumber(rec.executeThreshold, 65)
  const archivedCompartmentCount = optionalFiniteNumber(rec.archivedCompartmentCount)
  const totalInputTokens =
    rec.totalInputTokens === null
      ? null
      : optionalFiniteNumber(rec.totalInputTokens)
  const hostLimitations = Array.isArray(rec.hostLimitations)
    ? rec.hostLimitations.filter((item): item is string => typeof item === "string")
    : undefined
  const tailHygiene = normalizeTailHygiene(rec.tailHygiene)
  const recompProgress = normalizeRecompProgress(rec.recompProgress)
  const dreamerProgress = normalizeDreamerProgress(rec.dreamerProgress)
  const dreamerBacklog = normalizeDreamerBacklog(rec.dreamerBacklog)

  const snapshot: SidebarSnapshot = {
    sessionId,
    usagePercentage: finiteNumber(rec.usagePercentage, 0),
    inputTokens: finiteNumber(rec.inputTokens, 0),
    contextLimit: finiteNumber(rec.contextLimit, 0),
    executeThreshold,
    ...(typeof rec.executeThresholdClamped === "boolean"
      ? { executeThresholdClamped: rec.executeThresholdClamped }
      : {}),
    ...(typeof rec.compaction_enabled === "boolean"
      ? { compaction_enabled: rec.compaction_enabled }
      : {}),
    systemPromptTokens: finiteNumber(rec.systemPromptTokens, 0),
    docsTokens: finiteNumber(rec.docsTokens, 0),
    compartmentTokens: finiteNumber(rec.compartmentTokens, 0),
    factTokens: finiteNumber(rec.factTokens, 0),
    memoryTokens: finiteNumber(rec.memoryTokens, 0),
    profileTokens: finiteNumber(rec.profileTokens, 0),
    conversationTokens: finiteNumber(rec.conversationTokens, 0),
    toolCallTokens: finiteNumber(rec.toolCallTokens, 0),
    toolDefinitionTokens: finiteNumber(rec.toolDefinitionTokens, 0),
    compartmentCount: finiteNumber(rec.compartmentCount, 0),
    ...(archivedCompartmentCount !== undefined ? { archivedCompartmentCount } : {}),
    memoryCount: finiteNumber(rec.memoryCount, 0),
    memoryBlockCount: finiteNumber(rec.memoryBlockCount, 0),
    pendingOpsCount: finiteNumber(rec.pendingOpsCount, 0),
    historianRunning: rec.historianRunning === true,
    sessionNoteCount: finiteNumber(rec.sessionNoteCount, 0),
    readySmartNoteCount: finiteNumber(rec.readySmartNoteCount, 0),
    ...(totalInputTokens !== undefined ? { totalInputTokens } : {}),
    lastTransformError: typeof rec.lastTransformError === "string" ? rec.lastTransformError : null,
    ...(typeof rec.projectBindingWarning === "string"
      ? { projectBindingWarning: rec.projectBindingWarning }
      : {}),
    ...(hostLimitations && hostLimitations.length > 0 ? { hostLimitations } : {}),
    ...(typeof rec.forkHistoryGap === "boolean" ? { forkHistoryGap: rec.forkHistoryGap } : {}),
    ...(tailHygiene !== undefined ? { tailHygiene } : {}),
    ...(recompProgress !== undefined ? { recompProgress } : {}),
    ...(dreamerProgress !== undefined ? { dreamerProgress } : {}),
    lastDreamerRunAt:
      typeof rec.lastDreamerRunAt === "number" && Number.isFinite(rec.lastDreamerRunAt)
        ? rec.lastDreamerRunAt
        : null,
    ...(dreamerBacklog !== undefined ? { dreamerBacklog } : {}),
  }

  return snapshot
}

function setBounded<K, V>(map: Map<K, V>, key: K, value: V, maxSize: number): void {
  if (map.has(key)) map.delete(key)
  map.set(key, value)
  while (map.size > maxSize) {
    const oldest = map.keys().next().value
    if (oldest === undefined) break
    map.delete(oldest)
  }
}

export class MagicContextBridge {
  private readonly storageDirs: string[]
  private readonly healthTimeoutMs: number
  private readonly rpcTimeoutMs: number
  private readonly stickyTtlMs: number
  private readonly now: () => number
  private readonly realpathFn?: (p: string) => string

  private readonly sessionEndpoints = new Map<string, CachedEndpoint>()
  private readonly stickySnapshots = new Map<string, CachedSnapshot>()

  constructor(options: MagicContextBridgeOptions = {}) {
    this.storageDirs =
      options.storageDirs && options.storageDirs.length > 0
        ? options.storageDirs
        : options.storageDir
          ? [options.storageDir]
          : resolveStorageDirs()
    this.healthTimeoutMs = options.healthTimeoutMs ?? DEFAULT_HEALTH_TIMEOUT_MS
    this.rpcTimeoutMs = options.rpcTimeoutMs ?? DEFAULT_RPC_TIMEOUT_MS
    this.stickyTtlMs = options.stickyTtlMs ?? DEFAULT_STICKY_TTL_MS
    this.now = options.now ?? (() => Date.now())
    this.realpathFn = options.realpathFn
  }

  clear(): void {
    this.sessionEndpoints.clear()
    this.stickySnapshots.clear()
  }

  async getSidebarSnapshot(sessionId: string, directory: string): Promise<SnapshotRpcResult> {
    // Attempt 1: reuse cached session endpoint if present
    const cached = this.sessionEndpoints.get(sessionId)
    if (cached) {
      const firstTry = await this.fetchSnapshotFrom(cached, sessionId, directory)
      if (firstTry.ok) {
        return this.handleSnapshotResult(sessionId, directory, cached, firstTry.snapshot)
      }
      // Any failure evicts the cached endpoint and re-discovers once: a 400/404 or an
      // `{ error }` envelope can mean the port now belongs to a different process.
      this.sessionEndpoints.delete(sessionId)
    }

    // Attempt 2: discover healthy server(s) for directory, falling back to global owner scan
    const resolved = await this.resolveEndpoint(sessionId, directory)
    if (!resolved) {
      return this.fallbackOrUnavailable(
        sessionId,
        "not_running",
        "Magic Context RPC server not detected",
      )
    }

    const attempt = await this.fetchSnapshotFrom(resolved, sessionId, directory)
    if (attempt.ok) {
      return this.handleSnapshotResult(sessionId, directory, resolved, attempt.snapshot)
    }

    this.sessionEndpoints.delete(sessionId)
    return this.fallbackOrUnavailable(sessionId, "rpc_error", attempt.error)
  }

  private async handleSnapshotResult(
    sessionId: string,
    directory: string,
    endpoint: CachedEndpoint,
    snapshot: SidebarSnapshot,
  ): Promise<SnapshotRpcResult> {
    if (snapshot.inputTokens > 0) {
      setBounded(this.sessionEndpoints, sessionId, endpoint, MAX_SESSION_ENDPOINTS)
      setBounded(
        this.stickySnapshots,
        sessionId,
        { snapshot, cachedAt: this.now() },
        MAX_STICKY_ENTRIES,
      )
      return { status: "ok", snapshot }
    }

    // inputTokens <= 0: if we previously had a non-zero sticky snapshot and haven't
    // confirmed ownership, verify whether another live server actually owns this session.
    const hadSticky = this.recallSticky(sessionId) !== null
    if (hadSticky && !endpoint.ownerConfirmed) {
      const stillOwns = await this.checkSessionOwner(endpoint.record, sessionId)
      if (!stillOwns) {
        const realOwner = await this.findSessionOwnerAcrossAll(sessionId, endpoint.record)
        if (realOwner) {
          const retry = await this.fetchSnapshotFrom(realOwner, sessionId, directory)
          if (retry.ok) {
            return this.handleSnapshotResult(sessionId, directory, realOwner, retry.snapshot)
          }
        }
      }
    }

    // Authoritative zero clears the sticky cache
    this.stickySnapshots.delete(sessionId)
    if (endpoint.ownerConfirmed) {
      setBounded(this.sessionEndpoints, sessionId, endpoint, MAX_SESSION_ENDPOINTS)
    }
    return { status: "ok", snapshot }
  }

  private fallbackOrUnavailable(
    sessionId: string,
    reason: "not_running" | "rpc_error",
    message: string,
  ): SnapshotRpcResult {
    const sticky = this.recallSticky(sessionId)
    if (sticky) {
      // A cached snapshot is not live: never replay an in-flight recomp as active, or the
      // window would show a frozen "comparting ⟳" (and fast-poll) for the whole sticky TTL.
      // Dropping it lets the window's bounded carry-forward take over.
      const phase = sticky.recompProgress?.phase
      if (phase === "recomp" || phase === "migration") {
        const { recompProgress: _active, ...rest } = sticky
        return { status: "ok", snapshot: rest }
      }
      return { status: "ok", snapshot: sticky }
    }
    return { status: "unavailable", reason, message }
  }

  private recallSticky(sessionId: string): SidebarSnapshot | null {
    const entry = this.stickySnapshots.get(sessionId)
    if (!entry) return null
    if (this.now() - entry.cachedAt > this.stickyTtlMs) {
      this.stickySnapshots.delete(sessionId)
      return null
    }
    return entry.snapshot
  }

  private async resolveEndpoint(
    sessionId: string,
    directory: string,
  ): Promise<CachedEndpoint | null> {
    const dirCandidates = directory ? this.readDirectoryPortFiles(directory) : []
    const healthy: RpcPortRecord[] = []
    for (const candidate of dirCandidates) {
      if (await this.healthCheck(candidate)) {
        healthy.push(candidate)
      }
    }

    if (healthy.length === 1) {
      return { record: healthy[0], ownerConfirmed: false }
    }

    if (healthy.length > 1) {
      for (const candidate of healthy) {
        if (await this.checkSessionOwner(candidate, sessionId)) {
          return { record: candidate, ownerConfirmed: true }
        }
      }
      // Brand-new session not yet claimed: use newest healthy server without locking
      return { record: healthy[0], ownerConfirmed: false }
    }

    // Directory had no healthy candidates: scan every RPC subdirectory for session owner
    return this.findSessionOwnerAcrossAll(sessionId)
  }

  private async findSessionOwnerAcrossAll(
    sessionId: string,
    exclude?: RpcPortRecord,
  ): Promise<CachedEndpoint | null> {
    const subdirs: string[] = []
    for (const storageDir of this.storageDirs) {
      const rpcRoot = path.join(storageDir, "rpc")
      try {
        for (const name of readdirSync(rpcRoot)) subdirs.push(path.join(rpcRoot, name))
      } catch {
        // This storage dir has no rpc folder; try the next one.
      }
    }
    if (subdirs.length === 0) return null

    const candidates: RpcPortRecord[] = []
    const seen = new Set<string>()
    for (const dir of subdirs) {
      for (const rec of this.readPortFilesInDir(dir)) {
        if (exclude && rec.port === exclude.port && rec.pid === exclude.pid) continue
        // Dedupe by full identity: a stale record for a dead pid must not shadow a
        // live server that later reused the same port.
        const dedup = `${rec.port}:${rec.pid}:${rec.instance_id ?? ""}`
        if (seen.has(dedup)) continue
        seen.add(dedup)
        candidates.push(rec)
      }
    }

    candidates.sort((a, b) => b.started_at - a.started_at)
    for (const candidate of candidates) {
      if (!(await this.healthCheck(candidate))) continue
      if (await this.checkSessionOwner(candidate, sessionId)) {
        return { record: candidate, ownerConfirmed: true }
      }
    }
    return null
  }

  private readDirectoryPortFiles(directory: string): RpcPortRecord[] {
    const canonicalHash = projectHash(directory, this.realpathFn)
    const legacyHash = legacyProjectHash(directory)
    const dirs: string[] = []
    for (const storageDir of this.storageDirs) {
      dirs.push(path.join(storageDir, "rpc", canonicalHash))
      if (legacyHash !== canonicalHash) dirs.push(path.join(storageDir, "rpc", legacyHash))
    }
    const records: RpcPortRecord[] = []
    const seen = new Set<string>()

    for (const dir of dirs) {
      for (const rec of this.readPortFilesInDir(dir)) {
        const dedup = `${rec.port}:${rec.pid}:${rec.instance_id ?? ""}`
        if (seen.has(dedup)) continue
        seen.add(dedup)
        records.push(rec)
      }
    }

    records.sort((a, b) => b.started_at - a.started_at)
    return records
  }

  private readPortFilesInDir(dir: string): RpcPortRecord[] {
    const records: RpcPortRecord[] = []
    let entries: string[]
    try {
      entries = readdirSync(dir)
    } catch {
      return records
    }

    for (const entry of entries) {
      const isJsonPort = entry.startsWith("port-") && entry.endsWith(".json")
      const isLegacyPort = entry === "port"
      if (!isJsonPort && !isLegacyPort) continue
      try {
        const content = readFileSync(path.join(dir, entry), "utf-8")
        const parsed = parseRpcPortFile(content)
        if (parsed) records.push(parsed)
      } catch {
        // Ignore unreadable or disappearing port files
      }
    }

    return records
  }

  private async healthCheck(record: RpcPortRecord): Promise<boolean> {
    try {
      const res = await this.fetchWithTimeout(
        `http://127.0.0.1:${record.port}/health`,
        { method: "GET" },
        this.healthTimeoutMs,
      )
      if (!res.ok) return false
      if (record.pid === 0) return true
      const body = (await res.json()) as { pid?: unknown; instance_id?: unknown }
      if (body.pid !== record.pid) return false
      return (
        body.instance_id === undefined ||
        record.instance_id === undefined ||
        body.instance_id === record.instance_id
      )
    } catch {
      return false
    }
  }

  private async checkSessionOwner(record: RpcPortRecord, sessionId: string): Promise<boolean> {
    try {
      const res = await this.fetchWithTimeout(
        `http://127.0.0.1:${record.port}/rpc/session-owner`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(record.token ? { Authorization: `Bearer ${record.token}` } : {}),
          },
          body: JSON.stringify({ sessionId }),
        },
        this.rpcTimeoutMs,
      )
      if (!res.ok) return false
      const body = (await res.json()) as { owner?: unknown }
      return body.owner === true
    } catch {
      return false
    }
  }

  private async fetchSnapshotFrom(
    endpoint: CachedEndpoint,
    sessionId: string,
    directory: string,
  ): Promise<
    | { ok: true; snapshot: SidebarSnapshot }
    | { ok: false; retryable: boolean; error: string }
  > {
    try {
      const res = await this.fetchWithTimeout(
        `http://127.0.0.1:${endpoint.record.port}/rpc/sidebar-snapshot`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(endpoint.record.token
              ? { Authorization: `Bearer ${endpoint.record.token}` }
              : {}),
          },
          body: JSON.stringify({ sessionId, directory }),
        },
        this.rpcTimeoutMs,
      )
      if (!res.ok) {
        const text = await res.text().catch(() => "")
        const retryable = res.status === 401 || res.status >= 500
        return {
          ok: false,
          retryable,
          error: `RPC sidebar-snapshot failed (${res.status}): ${text}`,
        }
      }
      const raw = (await res.json()) as unknown
      const snapshot = normalizeSnapshot(raw, sessionId)
      if (!snapshot) {
        const msg =
          raw && typeof raw === "object" && typeof (raw as { error?: unknown }).error === "string"
            ? (raw as { error: string }).error
            : "Malformed sidebar-snapshot response"
        return { ok: false, retryable: false, error: msg }
      }
      return { ok: true, snapshot }
    } catch (error) {
      return {
        ok: false,
        retryable: true,
        error: error instanceof Error ? error.message : String(error),
      }
    }
  }

  private async fetchWithTimeout(
    url: string,
    init: RequestInit,
    timeoutMs: number,
  ): Promise<Response> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      return await fetch(url, { ...init, signal: controller.signal })
    } finally {
      clearTimeout(timer)
    }
  }
}
