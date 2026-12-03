import { createEffect, createSignal, on, onCleanup } from "solid-js"
import { Command, MenuItem, Panel, Slot, Style, type PanelTab, type Plugin } from "@opencode/plugin/gui"
import { MagicContextRpc } from "./contract"
import type { definition } from "./definition"
import type { GuiEnv } from "./env"
import { createSnapshotStore, type SessionTarget } from "./snapshot-store"
import type { SnapshotRpcResult } from "./types"
import { ContextPanel } from "./components/ContextPanel"
import { HeaderContextWidget } from "./components/HeaderContextWidget"
import css from "./styles.css?inline"

const PANEL_ID = "context"

export const setup: Plugin.Setup<typeof definition> = (ctx) => {
  const desktop = ctx.app.platform === "desktop"
  const panelKey = `${ctx.id}:${PANEL_ID}`
  const rpc = ctx.main(MagicContextRpc)

  const store = createSnapshotStore({
    fetcher: (input) => rpc.getSidebarSnapshot(input) as Promise<SnapshotRpcResult>,
  })

  const [version, setVersion] = createSignal(0)
  const unsubscribe = store.subscribe(() => setVersion(store.version()))

  const target = (session: {
    key: string
    id: string
    directory: string
    server: { local: boolean }
  }): SessionTarget => ({
    key: session.key,
    sessionId: session.id,
    directory: session.directory,
    local: desktop && session.server.local,
  })

  const env: GuiEnv = {
    ctx,
    store,
    entry(key) {
      version()
      return store.get(key)
    },
    mode: () => ctx.appearance.mode(),
    panelKey,
    target,
  }

  ctx.add(Style, css)

  // ---- active session tracking -------------------------------------------------
  if (desktop) {
    createEffect(() => {
      const session = ctx.sessions.current()
      store.setActive(session ? target(session) : null)
    })

    // Desktop events: new messages / status transitions → debounced refresh.
    createEffect(
      on(
        () => {
          const session = ctx.sessions.current()
          if (!session || !session.server.local) return null
          try {
            const data = session.server.data
            const messages = data.session.message.list(session.id)
            return {
              session,
              status: data.session.status(session.id),
              count: messages.length,
              last: messages[messages.length - 1],
            }
          } catch {
            return null
          }
        },
        (state, prev) => {
          if (!state || !prev) return
          if (state.session.key !== prev.session.key) return // setActive already fetched
          if (state.status !== prev.status || state.count !== prev.count || state.last !== prev.last) {
            store.scheduleRefresh(target(state.session))
          }
        },
      ),
    )
  }

  // ---- header widget -----------------------------------------------------------
  ctx.add(Slot, {
    at: "session.header",
    order: 20,
    render: (input) => <HeaderContextWidget env={env} session={input.session} compact={input.compact} />,
  })

  // ---- side panel --------------------------------------------------------------
  const tab: PanelTab = {
    id: PANEL_ID,
    get title() {
      return ctx.t("panel.title")
    },
    closable: "hover",
  }

  ctx.add(Panel, {
    id: PANEL_ID,
    region: "side",
    width: "narrow",
    mobile: {
      get title() {
        return ctx.t("panel.title")
      },
      order: 45,
      kind: "menu",
      icon: ctx.icons.context,
    },
    list: (input) => (input.open.includes(PANEL_ID) ? [tab] : []),
    render: (props) => <ContextPanel env={env} session={props.session} />,
    focus: (input) => {
      if (desktop && input.session.server.local) {
        void store.refresh(target(input.session))
      }
    },
  })

  ctx.add(MenuItem, (): MenuItem => ({
    menu: "session.panel",
    id: "open",
    title: ctx.t("menu.open"),
    icon: ctx.icons.context,
    keybind: `${ctx.id}.toggle`,
    run: () => {
      const session = ctx.sessions.current()
      if (session) ctx.layout.open(panelKey, session)
    },
  }))

  ctx.add(Command, (): Command => ({
    id: "toggle",
    title: ctx.t("command.toggle"),
    group: ctx.t("command.group"),
    section: "session",
    bind: "mod+shift+m",
    enabled: !!ctx.sessions.current(),
    run: () => {
      const session = ctx.sessions.current()
      if (session) ctx.layout.toggle(panelKey, session)
    },
  }))

  onCleanup(() => {
    unsubscribe()
    store.dispose()
  })
}
