import path from "node:path"
import { describe, expect, it, vi } from "vitest"
import { createServerPlugin } from "../src/server/index"

function makeCtx(options?: Record<string, unknown>) {
  const dispose = vi.fn()
  const register = vi.fn(async (_def: any, _handlers: any) => ({ dispose, events: { emit: vi.fn() } }))
  return {
    ctx: { options, location: { directory: "/srv/other" }, rpc: { register } },
    register,
    dispose,
  }
}

function fakeBridge(impl?: (sessionId: string, directory: string) => Promise<unknown>) {
  const getSidebarSnapshot = vi.fn(impl ?? (async () => ({ status: "unavailable", reason: "not_running", message: "Magic Context is not running" })))
  const clear = vi.fn()
  return { getSidebarSnapshot, clear }
}

describe("server plugin", () => {
  it("registers the magic-context-gui rpc with getSidebarSnapshot", async () => {
    const { ctx, register } = makeCtx()
    const plugin = createServerPlugin({ makeBridge: () => fakeBridge() as any })
    await plugin.setup(ctx as any)
    expect(register).toHaveBeenCalledTimes(1)
    const [def, handlers] = register.mock.calls[0]
    expect(def.id).toBe("magic-context-gui")
    expect(Object.keys(handlers)).toEqual(["getSidebarSnapshot"])
  })

  it("uses input.directory, not ctx.location", async () => {
    const bridge = fakeBridge()
    const { ctx, register } = makeCtx()
    await createServerPlugin({ makeBridge: () => bridge as any }).setup(ctx as any)
    await register.mock.calls[0][1].getSidebarSnapshot({ sessionId: "ses_1", directory: "/srv/proj" }, {})
    expect(bridge.getSidebarSnapshot).toHaveBeenCalledWith("ses_1", "/srv/proj")
  })

  it("passes storageDir option into storage dir candidates", async () => {
    const makeBridge = vi.fn(() => fakeBridge() as any)
    const dir = path.resolve("/srv/mc")
    const { ctx } = makeCtx({ storageDir: dir })
    await createServerPlugin({ makeBridge }).setup(ctx as any)
    expect((makeBridge.mock.calls[0] as any)[0].storageDirs[0]).toBe(dir)
  })

  it("maps a thrown bridge error to rpc_error", async () => {
    const bridge = fakeBridge(async () => {
      throw new Error("boom")
    })
    const { ctx, register } = makeCtx()
    await createServerPlugin({ makeBridge: () => bridge as any }).setup(ctx as any)
    const result = await register.mock.calls[0][1].getSidebarSnapshot({ sessionId: "s", directory: "/srv/proj" }, {})
    expect(result).toEqual({ status: "unavailable", reason: "rpc_error", message: "boom" })
  })

  it("cleanup disposes the registration and clears the bridge", async () => {
    const bridge = fakeBridge()
    const { ctx, dispose } = makeCtx()
    const cleanup = await createServerPlugin({ makeBridge: () => bridge as any }).setup(ctx as any)
    await cleanup()
    expect(dispose).toHaveBeenCalledTimes(1)
    expect(bridge.clear).toHaveBeenCalledTimes(1)
  })
})
