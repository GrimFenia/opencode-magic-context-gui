import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import http from "node:http"
import type { AddressInfo } from "node:net"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import {
  MagicContextBridge,
  canonicalProjectDirectory,
  legacyProjectHash,
  normalizeSnapshot,
  parseRpcPortFile,
  projectDirectoryKey,
  projectHash,
  resolveStorageDir,
  resolveStorageDirs,
} from "../src/server/rpc-bridge"

interface MockRpcServer {
  port: number
  pid: number
  instanceId: string
  token: string
  close(): Promise<void>
}

const tempDirs: string[] = []
const servers: MockRpcServer[] = []

function makeTempDir(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "mc-gui-test-"))
  tempDirs.push(dir)
  return dir
}

async function startMockServer(opts: {
  pid?: number
  instanceId?: string
  token?: string
  onRpc: (
    method: string,
    params: Record<string, unknown>,
    headers: http.IncomingHttpHeaders,
  ) => { status?: number; body: unknown }
}): Promise<MockRpcServer> {
  const pid = opts.pid ?? 4242
  const instanceId = opts.instanceId ?? "inst-1"
  const token = opts.token ?? "secret-token"
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1")
    if (req.method === "GET" && url.pathname === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" })
      res.end(JSON.stringify({ ok: true, pid, instance_id: instanceId }))
      return
    }
    if (req.method === "POST" && url.pathname.startsWith("/rpc/")) {
      let raw = ""
      req.on("data", (chunk) => {
        raw += String(chunk)
      })
      req.on("end", () => {
        const auth = req.headers.authorization
        if (token && auth !== `Bearer ${token}`) {
          res.writeHead(401, { "Content-Type": "application/json" })
          res.end(JSON.stringify({ error: "Unauthorized" }))
          return
        }
        const method = url.pathname.slice(5)
        const params = raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
        const reply = opts.onRpc(method, params, req.headers)
        res.writeHead(reply.status ?? 200, { "Content-Type": "application/json" })
        res.end(JSON.stringify(reply.body))
      })
      return
    }
    res.writeHead(404)
    res.end()
  })

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const port = (server.address() as AddressInfo).port
  const handle: MockRpcServer = {
    port,
    pid,
    instanceId,
    token,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
  servers.push(handle)
  return handle
}

function makeRawSnapshot(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    sessionId: "ses_1",
    usagePercentage: 42.3,
    inputTokens: 85_000,
    contextLimit: 200_000,
    executeThreshold: 65,
    systemPromptTokens: 12_000,
    docsTokens: 0,
    compartmentTokens: 18_000,
    factTokens: 0,
    memoryTokens: 6_000,
    profileTokens: 0,
    conversationTokens: 24_000,
    toolCallTokens: 20_000,
    toolDefinitionTokens: 5_000,
    compartmentCount: 4,
    memoryCount: 48,
    memoryBlockCount: 12,
    pendingOpsCount: 2,
    historianRunning: false,
    sessionNoteCount: 3,
    readySmartNoteCount: 1,
    totalInputTokens: 120_000,
    lastTransformError: null,
    lastDreamerRunAt: 1_700_000_000_000,
    ...overrides,
  }
}

afterEach(async () => {
  while (servers.length > 0) {
    const s = servers.pop()!
    await s.close()
  }
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe("path canonicalization, storage dir, and port parsing", () => {
  it("normalizes Windows drive, long-path, drive-root, UNC, and POSIX paths identically to Magic Context", () => {
    expect(projectDirectoryKey("C:\\Work\\Proj\\")).toBe("c:/work/proj")
    expect(projectDirectoryKey("c:/work/proj")).toBe("c:/work/proj")
    expect(projectDirectoryKey("C:\\")).toBe("c:")
    expect(projectDirectoryKey("\\\\?\\C:\\Work\\Foo\\")).toBe("c:/work/foo")
    expect(projectDirectoryKey("\\\\?\\UNC\\Server\\Share\\Repo\\")).toBe("//server/share/repo")

    expect(projectHash("C:\\Work\\Proj\\", (p) => p)).toBe(
      projectHash("c:/work/proj", (p) => p),
    )
    expect(canonicalProjectDirectory("C:\\Work\\Proj\\", () => "C:\\Work\\Proj")).toBe(
      "c:/work/proj",
    )
    expect(legacyProjectHash("/tmp/repo///")).toBe(legacyProjectHash("/tmp/repo"))
  })

  it.runIf(process.platform !== "win32")("keeps POSIX paths case-sensitive and strips trailing slashes (macOS/Linux)", () => {
    expect(projectDirectoryKey("/Work/Proj/")).toBe("/Work/Proj")
    expect(projectDirectoryKey("/srv/proj")).toBe("/srv/proj")
    expect(projectHash("/srv/proj/", (p) => p)).toBe(projectHash("/srv/proj", (p) => p))
    expect(resolveStorageDir({}, "/home/dev")).toBe("/home/dev/.local/share/cortexkit/magic-context")
  })

  it("lists storage dir candidates: plugin option, then env-resolved, then home default, deduped", () => {
    const home = path.resolve("D:\\home")
    const homeDefault = path.join(home, ".local", "share", "cortexkit", "magic-context")
    const custom = path.resolve("D:\\mc-store")
    const xdg = path.resolve("D:\\xdg")

    expect(resolveStorageDirs({ env: {}, homeDir: home })).toEqual([homeDefault])
    expect(resolveStorageDirs({ option: custom, env: { XDG_DATA_HOME: xdg }, homeDir: home })).toEqual([
      custom,
      path.join(xdg, "cortexkit", "magic-context"),
      homeDefault,
    ])
    // Relative or non-string options are ignored; duplicates collapse.
    expect(resolveStorageDirs({ option: "relative/dir", env: {}, homeDir: home })).toEqual([homeDefault])
    expect(resolveStorageDirs({ option: 42, env: {}, homeDir: home })).toEqual([homeDefault])
    expect(resolveStorageDirs({ option: homeDefault, env: {}, homeDir: home })).toEqual([homeDefault])
  })

  it("resolves storage dir in precedence order: absolute env -> XDG_DATA_HOME -> home default", () => {
    const absOverride = path.resolve("C:\\custom\\mc-store")
    expect(resolveStorageDir({ MAGIC_CONTEXT_STORAGE_DIR: absOverride }, "D:\\home")).toBe(
      absOverride,
    )
    expect(
      resolveStorageDir(
        { MAGIC_CONTEXT_STORAGE_DIR: "relative/ignored", XDG_DATA_HOME: "C:\\xdg" },
        "D:\\home",
      ),
    ).toBe(path.join("C:\\xdg", "cortexkit", "magic-context"))
    expect(resolveStorageDir({}, "D:\\home")).toBe(
      path.join("D:\\home", ".local", "share", "cortexkit", "magic-context"),
    )
  })

  it("parses port-*.json, legacy plain-text port files, and rejects corrupt data", () => {
    expect(
      parseRpcPortFile(
        JSON.stringify({ port: 51234, pid: 99, started_at: 1000, token: "abc", instance_id: "x" }),
      ),
    ).toEqual({ port: 51234, pid: 99, started_at: 1000, token: "abc", instance_id: "x" })

    expect(parseRpcPortFile("54321\n")).toEqual({ port: 54321, pid: 0, started_at: 0 })
    expect(parseRpcPortFile("{not json")).toBeNull()
    expect(parseRpcPortFile("0")).toBeNull()
    expect(parseRpcPortFile("99999")).toBeNull()
  })

  it("normalizes snapshots safely when upstream includes extra, missing, or malformed fields", () => {
    expect(normalizeSnapshot({ error: "boom" }, "ses_1")).toBeNull()
    expect(normalizeSnapshot(null, "ses_1")).toBeNull()

    const normalized = normalizeSnapshot(
      {
        inputTokens: 10_000,
        contextLimit: Number.NaN,
        usagePercentage: 12.5,
        tailHygiene: { u: 100, t: "bad", severity: 0.5, evaluable: true },
        recompProgress: { phase: "invalid-phase" },
        dreamerBacklog: { okTask: { pending: 1, total: 5 }, badTask: { pending: "x", total: 2 } },
        unknownFutureField: { nested: true },
      },
      "ses_fallback",
    )
    expect(normalized).not.toBeNull()
    expect(normalized!.sessionId).toBe("ses_fallback")
    expect(normalized!.contextLimit).toBe(0)
    expect(normalized!.executeThreshold).toBe(65)
    expect(normalized!.tailHygiene).toBeUndefined()
    expect(normalized!.recompProgress).toBeUndefined()
    expect(normalized!.dreamerBacklog).toEqual({ okTask: { pending: 1, total: 5 } })
    expect("unknownFutureField" in normalized!).toBe(false)
  })
})

describe("MagicContextBridge live RPC discovery, multi-server ownership, and sticky cache", () => {
  it("skips corrupt/dead/mismatched port files and authenticates with Bearer token", async () => {
    const storageDir = makeTempDir()
    const projectDir = makeTempDir()
    const hashDir = path.join(storageDir, "rpc", projectHash(projectDir))
    mkdirSync(hashDir, { recursive: true })

    let seenAuth: string | undefined
    const live = await startMockServer({
      pid: 7777,
      instanceId: "live-inst",
      token: "tok-live",
      onRpc: (method, _params, headers) => {
        seenAuth = headers.authorization
        if (method === "sidebar-snapshot") return { body: makeRawSnapshot({ inputTokens: 85_000 }) }
        return { status: 404, body: { error: "not found" } }
      },
    })

    writeFileSync(path.join(hashDir, "port-1.json"), "{corrupt")
    writeFileSync(
      path.join(hashDir, "port-2.json"),
      JSON.stringify({ port: 1, pid: 1111, started_at: 9999 }),
    )
    writeFileSync(
      path.join(hashDir, "port-3.json"),
      JSON.stringify({ port: live.port, pid: 9999, started_at: 9000, token: "wrong" }),
    )
    writeFileSync(
      path.join(hashDir, "port-4.json"),
      JSON.stringify({
        port: live.port,
        pid: live.pid,
        started_at: 5000,
        token: live.token,
        instance_id: live.instanceId,
      }),
    )

    const bridge = new MagicContextBridge({ storageDir, healthTimeoutMs: 500, rpcTimeoutMs: 1000 })
    const res = await bridge.getSidebarSnapshot("ses_1", projectDir)
    expect(res.status).toBe("ok")
    if (res.status === "ok") {
      expect(res.snapshot.inputTokens).toBe(85_000)
    }
    expect(seenAuth).toBe("Bearer tok-live")
  })

  it("supports legacy plain-text port file without requiring pid match", async () => {
    const storageDir = makeTempDir()
    const projectDir = makeTempDir()
    const legacyDir = path.join(storageDir, "rpc", legacyProjectHash(projectDir))
    mkdirSync(legacyDir, { recursive: true })

    const live = await startMockServer({
      pid: 8888,
      token: "",
      onRpc: () => ({ body: makeRawSnapshot({ inputTokens: 12_000 }) }),
    })
    writeFileSync(path.join(legacyDir, "port"), `${live.port}\n`)

    const bridge = new MagicContextBridge({ storageDir })
    const res = await bridge.getSidebarSnapshot("ses_1", projectDir)
    expect(res.status).toBe("ok")
    if (res.status === "ok") expect(res.snapshot.inputTokens).toBe(12_000)
  })

  it("uses session-owner when multiple servers share one directory and when directory misses", async () => {
    const storageDir = makeTempDir()
    const projectDir = makeTempDir()
    const hashDir = path.join(storageDir, "rpc", projectHash(projectDir))
    mkdirSync(hashDir, { recursive: true })

    const ownerA = await startMockServer({
      pid: 1001,
      instanceId: "a",
      token: "tok-a",
      onRpc: (method, params) => {
        if (method === "session-owner") return { body: { owner: params.sessionId === "ses_A" } }
        return { body: makeRawSnapshot({ sessionId: "ses_A", inputTokens: 64_000 }) }
      },
    })
    const otherB = await startMockServer({
      pid: 1002,
      instanceId: "b",
      token: "tok-b",
      onRpc: (method) => {
        if (method === "session-owner") return { body: { owner: false } }
        return { body: makeRawSnapshot({ sessionId: "ses_A", inputTokens: 0 }) }
      },
    })

    writeFileSync(
      path.join(hashDir, "port-1001-a.json"),
      JSON.stringify({
        port: ownerA.port,
        pid: ownerA.pid,
        started_at: 1000,
        token: ownerA.token,
        instance_id: ownerA.instanceId,
      }),
    )
    writeFileSync(
      path.join(hashDir, "port-1002-b.json"),
      JSON.stringify({
        port: otherB.port,
        pid: otherB.pid,
        started_at: 5000,
        token: otherB.token,
        instance_id: otherB.instanceId,
      }),
    )

    const bridge = new MagicContextBridge({ storageDir })
    const res = await bridge.getSidebarSnapshot("ses_A", projectDir)
    expect(res.status).toBe("ok")
    if (res.status === "ok") expect(res.snapshot.inputTokens).toBe(64_000)

    // Cross-directory fallback when directory spelling has no matching hash folder
    const resFallback = await bridge.getSidebarSnapshot("ses_A", "C:\\nonexistent\\path")
    expect(resFallback.status).toBe("ok")
    if (resFallback.status === "ok") expect(resFallback.snapshot.inputTokens).toBe(64_000)
  })

  it("preserves sticky cache across transient outages, expires after TTL, honors authoritative zero, and re-discovers on 401", async () => {
    const storageDir = makeTempDir()
    const projectDir = makeTempDir()
    const hashDir = path.join(storageDir, "rpc", projectHash(projectDir))
    mkdirSync(hashDir, { recursive: true })

    let tokens = 50_000
    let now = 1_000_000
    let server = await startMockServer({
      pid: 3001,
      instanceId: "s1",
      token: "tok-1",
      onRpc: (method) => {
        if (method === "session-owner") return { body: { owner: true } }
        return { body: makeRawSnapshot({ inputTokens: tokens }) }
      },
    })
    const portFile = path.join(hashDir, "port-3001-s1.json")
    writeFileSync(
      portFile,
      JSON.stringify({
        port: server.port,
        pid: server.pid,
        started_at: 1000,
        token: server.token,
        instance_id: server.instanceId,
      }),
    )

    const bridge = new MagicContextBridge({
      storageDir,
      stickyTtlMs: 60_000,
      now: () => now,
    })

    // First call populates sticky cache
    const r1 = await bridge.getSidebarSnapshot("ses_1", projectDir)
    expect(r1.status === "ok" && r1.snapshot.inputTokens).toBe(50_000)

    // Server dies -> sticky cache serves last good snapshot within TTL
    await server.close()
    now += 30_000
    const r2 = await bridge.getSidebarSnapshot("ses_1", projectDir)
    expect(r2.status === "ok" && r2.snapshot.inputTokens).toBe(50_000)

    // Past TTL -> returns unavailable
    now += 40_000
    const r3 = await bridge.getSidebarSnapshot("ses_1", projectDir)
    expect(r3.status).toBe("unavailable")

    // New server restarts with new token on new port -> re-discovers cleanly
    tokens = 72_000
    server = await startMockServer({
      pid: 3002,
      instanceId: "s2",
      token: "tok-2",
      onRpc: (method) => {
        if (method === "session-owner") return { body: { owner: true } }
        return { body: makeRawSnapshot({ inputTokens: tokens }) }
      },
    })
    rmSync(portFile)
    writeFileSync(
      path.join(hashDir, "port-3002-s2.json"),
      JSON.stringify({
        port: server.port,
        pid: server.pid,
        started_at: 2000,
        token: server.token,
        instance_id: server.instanceId,
      }),
    )

    const r4 = await bridge.getSidebarSnapshot("ses_1", projectDir)
    expect(r4.status === "ok" && r4.snapshot.inputTokens).toBe(72_000)

    // Authoritative zero from owning server clears sticky cache
    tokens = 0
    const r5 = await bridge.getSidebarSnapshot("ses_1", projectDir)
    expect(r5.status === "ok" && r5.snapshot.inputTokens).toBe(0)

    // Now if server dies again, sticky cache must NOT resurrect 72_000
    await server.close()
    const r6 = await bridge.getSidebarSnapshot("ses_1", projectDir)
    expect(r6.status).toBe("unavailable")
  })

  it("cross-directory scan is not shadowed by a stale port file reusing the live server's port", async () => {
    const storageDir = makeTempDir()
    const live = await startMockServer({
      pid: 5001,
      instanceId: "live",
      token: "tok-live",
      onRpc: (method, params) => {
        if (method === "session-owner") return { body: { owner: params.sessionId === "ses_X" } }
        return { body: makeRawSnapshot({ sessionId: "ses_X", inputTokens: 33_000 }) }
      },
    })
    // Stale record (dead pid, same port) in a directory read first, and newer started_at
    const staleDir = path.join(storageDir, "rpc", "0000000000000000")
    const liveDir = path.join(storageDir, "rpc", "ffffffffffffffff")
    mkdirSync(staleDir, { recursive: true })
    mkdirSync(liveDir, { recursive: true })
    writeFileSync(
      path.join(staleDir, "port-9999-old.json"),
      JSON.stringify({ port: live.port, pid: 9999, started_at: 9000, token: "tok-old", instance_id: "old" }),
    )
    writeFileSync(
      path.join(liveDir, "port-5001-live.json"),
      JSON.stringify({ port: live.port, pid: live.pid, started_at: 1000, token: live.token, instance_id: live.instanceId }),
    )

    const bridge = new MagicContextBridge({ storageDir })
    const res = await bridge.getSidebarSnapshot("ses_X", "C:\\no\\such\\dir")
    expect(res.status).toBe("ok")
    if (res.status === "ok") expect(res.snapshot.inputTokens).toBe(33_000)
  })

  it("evicts a cached endpoint after a non-retryable error and re-discovers the live server", async () => {
    const storageDir = makeTempDir()
    const projectDir = makeTempDir()
    const hashDir = path.join(storageDir, "rpc", projectHash(projectDir))
    mkdirSync(hashDir, { recursive: true })

    let aBroken = false
    const a = await startMockServer({
      pid: 7001,
      instanceId: "a",
      token: "tok-a",
      onRpc: (method) => {
        if (aBroken) return { status: 404, body: { error: "Unknown method" } }
        if (method === "session-owner") return { body: { owner: true } }
        return { body: makeRawSnapshot({ inputTokens: 11_000 }) }
      },
    })
    const aFile = path.join(hashDir, "port-7001-a.json")
    writeFileSync(aFile, JSON.stringify({ port: a.port, pid: a.pid, started_at: 1, token: a.token, instance_id: a.instanceId }))

    const bridge = new MagicContextBridge({ storageDir })
    const first = await bridge.getSidebarSnapshot("ses_1", projectDir)
    expect(first.status === "ok" && first.snapshot.inputTokens).toBe(11_000)

    // A stops serving snapshots (e.g. its port now belongs to something else); B takes over.
    aBroken = true
    rmSync(aFile)
    const b = await startMockServer({
      pid: 7002,
      instanceId: "b",
      token: "tok-b",
      onRpc: (method) => {
        if (method === "session-owner") return { body: { owner: true } }
        return { body: makeRawSnapshot({ inputTokens: 22_000 }) }
      },
    })
    writeFileSync(
      path.join(hashDir, "port-7002-b.json"),
      JSON.stringify({ port: b.port, pid: b.pid, started_at: 2, token: b.token, instance_id: b.instanceId }),
    )

    const second = await bridge.getSidebarSnapshot("ses_1", projectDir)
    expect(second.status === "ok" && second.snapshot.inputTokens).toBe(22_000)
  })

  it("finds a server in a later storage dir candidate when the first has no port files", async () => {
    const emptyStore = makeTempDir()
    const realStore = makeTempDir()
    const projectDir = makeTempDir()
    const hashDir = path.join(realStore, "rpc", projectHash(projectDir))
    mkdirSync(hashDir, { recursive: true })
    const server = await startMockServer({
      pid: 8001,
      instanceId: "z",
      token: "tok-z",
      onRpc: (method) => {
        if (method === "session-owner") return { body: { owner: true } }
        return { body: makeRawSnapshot({ inputTokens: 44_000 }) }
      },
    })
    writeFileSync(
      path.join(hashDir, "port-8001-z.json"),
      JSON.stringify({ port: server.port, pid: server.pid, started_at: 1, token: server.token, instance_id: server.instanceId }),
    )

    const bridge = new MagicContextBridge({ storageDirs: [emptyStore, realStore] })
    const res = await bridge.getSidebarSnapshot("ses_1", projectDir)
    expect(res.status === "ok" && res.snapshot.inputTokens).toBe(44_000)
  })

  it("sticky fallback never replays an active recompProgress as live", async () => {
    const storageDir = makeTempDir()
    const projectDir = makeTempDir()
    const hashDir = path.join(storageDir, "rpc", projectHash(projectDir))
    mkdirSync(hashDir, { recursive: true })
    const server = await startMockServer({
      pid: 6001,
      instanceId: "r",
      token: "tok-r",
      onRpc: (method) => {
        if (method === "session-owner") return { body: { owner: true } }
        return {
          body: makeRawSnapshot({
            recompProgress: { phase: "recomp", processedMessages: 5, totalMessages: 50, passCount: 1, compartmentsCreated: 0 },
          }),
        }
      },
    })
    writeFileSync(
      path.join(hashDir, "port-6001-r.json"),
      JSON.stringify({ port: server.port, pid: server.pid, started_at: 1, token: server.token, instance_id: server.instanceId }),
    )
    const bridge = new MagicContextBridge({ storageDir })
    const live = await bridge.getSidebarSnapshot("ses_1", projectDir)
    expect(live.status === "ok" && live.snapshot.recompProgress?.phase).toBe("recomp")

    await server.close()
    const sticky = await bridge.getSidebarSnapshot("ses_1", projectDir)
    expect(sticky.status).toBe("ok")
    if (sticky.status === "ok") {
      expect(sticky.snapshot.inputTokens).toBe(85_000)
      expect(sticky.snapshot.recompProgress ?? null).toBe(null)
    }
  })
})
