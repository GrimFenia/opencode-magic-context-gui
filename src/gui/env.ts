import type { Accessor } from "solid-js"
import type { Plugin } from "@opencode/plugin/gui"
import type { definition } from "./definition"
import type { SessionSnapshotEntry, SessionTarget, SnapshotStore } from "./snapshot-store"

export type GuiContext = Parameters<Plugin.Setup<typeof definition>>[0]

/** Window-wide shared state handed to every component. */
export interface GuiEnv {
  ctx: GuiContext
  store: SnapshotStore
  /** Reactive read of one session's entry (tracks store changes). */
  entry(key: string): SessionSnapshotEntry
  /** "light" | "dark", reactive. */
  mode: Accessor<"light" | "dark">
  /** Panel key `${ctx.id}:context`. */
  panelKey: string
  /** Builds a store target from a Desktop session. */
  target(session: { key: string; id: string; directory: string; server: { local: boolean } }): SessionTarget
}
