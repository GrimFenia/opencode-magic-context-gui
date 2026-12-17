"use strict"

const plugin = require("@opencode/plugin")
const ui = require("@opencode/ui")
const core = require("./lib/core")
const { renderHeader } = require("./render/header")
const { renderPanel } = require("./render/panel")

const RPC_ID = "magic-context-gui"
const RPC_METHOD = "getSidebarSnapshot"
const PANEL_ID = "main"

module.exports = plugin.defineWindow((ctx) => {
  const Server = ctx.GetService("Server")
  const Sessions = ctx.GetService("Sessions")
  const Layout = ctx.GetService("Layout")
  const Store = ctx.GetService("Store")
  const I18n = ctx.GetService("I18n")
  const System = ctx.GetService("System")

  /** @param {string} key @param {Record<string, any>} [args] */
  const t = (key, args) => I18n.T(key, args)

  /** Store key for a session: its folder plus id. */
  const keyOf = (sessionId, directory) => `${directory}|${sessionId}`

  // Remote: always call the RPC (`local: true`); the UI decides what "remote" means (R1).
  /** @param {{ sessionId: string, directory: string }} s */
  const target = (s) => ({ key: keyOf(s.sessionId, s.directory), sessionId: s.sessionId, directory: s.directory, local: true })
  /** @param {Session} session */
  const sessionTarget = (session) => target({ sessionId: session.id, directory: session.directory })

  const vis = core.createVisibilityTracker(() => System.Now())
  const store = core.createSnapshotStore({
    fetcher: async ({ sessionId, directory }) =>
      core.toSnapshotResult(
        await Server.RpcAsync(RPC_ID, RPC_METHOD, { sessionId, directory }, { directory, timeout: 5 }),
      ),
    isVisible: () => vis.isVisible(Layout.PanelState(PANEL_ID) !== "closed"),
  })

  const signal = ctx.CreateSignal()
  const unsubscribe = store.subscribe(() => signal.Fire())

  /** Keys with a user-started refresh in flight (background polls don't count). */
  const refreshing = new Set()

  const compact = Store.Value("compact", false)
  /** @type {string | null} */
  let hovered = null
  const setHovered = (key) => {
    if (hovered === key) return
    hovered = key
    signal.Fire()
  }

  // ---- active session tracking ----------------------------------------------------
  /** @type {{ id: string, messagesVersion: number, busy: boolean } | null} */
  let last = null
  const route = (session) => {
    last = session ? { id: session.id, messagesVersion: session.messagesVersion, busy: session.busy } : null
    hovered = null
    store.setActive(session ? sessionTarget(session) : null)
  }
  route(Sessions.Routed())

  Sessions.RoutedChanged.Connect((session) => route(session || null))

  Sessions.Changed.Connect((session) => {
    const routed = Sessions.Routed()
    if (!routed || !session || session.id !== routed.id) return
    const prev = last
    last = { id: session.id, messagesVersion: session.messagesVersion, busy: session.busy }
    if (prev && prev.id === session.id && (prev.messagesVersion !== session.messagesVersion || prev.busy !== session.busy)) {
      store.scheduleRefresh(sessionTarget(session))
    }
  })

  /** Sessions shown by a header pill: session id -> last target seen. */
  const headerTargets = new Map()

  Server.OnEvent("session.").Connect((event) => {
    const routed = Sessions.Routed()
    const data = event && event.data ? event.data : {}
    const props = data.properties || data
    const id =
      props.sessionID || props.sessionId || (props.info && (props.info.sessionID || props.info.id)) || null
    if (!id) return
    if (routed && id === routed.id) {
      store.scheduleRefresh(sessionTarget(routed))
      return
    }
    // Other sessions: refresh only those a header pill already asked for.
    const known = headerTargets.get(id)
    if (known && store.get(known.key).status !== "idle") store.scheduleRefresh(known)
  })

  // ---- header pill -----------------------------------------------------------------------
  const togglePanel = () => Layout.TogglePanel(PANEL_ID)

  ctx.AddSlot({
    id: "pill",
    at: "session.header",
    render: (view, props) => {
      if (!props.sessionId || !props.directory) return null
      vis.markHeader(props.active === true)
      const key = keyOf(props.sessionId, props.directory)
      const isLocal = Server.IsLocal()
      const compactHeader = props.compact === true
      // Non-routed sessions (split panes, second window) have no active fetch; start one.
      const tgt = target({ sessionId: props.sessionId, directory: props.directory })
      headerTargets.set(props.sessionId, tgt)
      if (core.shouldFetchForHeader(store.get(key))) store.scheduleRefresh(tgt)
      return view.Memo(
        `pill:${key}`,
        `${signal.Version()}:${view.dark}:${isLocal}:${compactHeader}`,
        () => renderHeader(ui, store.get(key), { dark: view.dark, isLocal, compact: compactHeader, onPress: togglePanel, t }),
      )
    },
  })

  // ---- side panel ------------------------------------------------------------------------
  ctx.AddPanel({
    id: PANEL_ID,
    title: I18n.T("panel.title"),
    icon: "context",
    width: 340,
    // Our own session.panel menu item below shows the shortcut; the built-in
    // launcher can't, and would add a second "+" entry.
    launcher: false,
    render: (view, props) => {
      const tgt = target({ sessionId: props.sessionId, directory: props.directory })
      const isLocal = Server.IsLocal()
      return view.Memo(
        `panel:${tgt.key}`,
        `${signal.Version()}:${view.dark}:${compact.Version()}:${hovered}:${isLocal}:${refreshing.has(tgt.key)}`,
        () =>
          renderPanel(ui, store.get(tgt.key), {
            dark: view.dark,
            isLocal,
            compact: compact.Get() === true,
            hovered,
            refreshing: refreshing.has(tgt.key),
            onRefresh: () => {
              if (refreshing.has(tgt.key)) return
              refreshing.add(tgt.key)
              signal.Fire()
              void store.refresh(tgt, { force: true }).finally(() => {
                refreshing.delete(tgt.key)
                signal.Fire()
              })
            },
            onToggleCompact: () => compact.Set(!(compact.Get() === true)),
            onHover: setHovered,
            t,
          }),
      )
    },
    onFocus: (props) => {
      void store.refresh(target({ sessionId: props.sessionId, directory: props.directory }))
    },
  })

  ctx.AddMenuItem({
    menu: "session.panel",
    id: "open",
    title: I18n.T("menu.open"),
    icon: "context",
    keybind: "magic-context-gui.toggle",
    opened: (sid) => Layout.PanelState(PANEL_ID, sid) !== "closed",
    run: () => Layout.OpenPanel(PANEL_ID),
  })

  ctx.AddCommand({
    id: "toggle",
    title: I18n.T("command.toggle"),
    group: I18n.T("command.group"),
    bind: "mod+alt+m",
    requiresSession: true,
    run: () => Layout.TogglePanel(PANEL_ID),
  })

  ctx.Disposing.Connect(() => {
    unsubscribe()
    store.dispose()
  })
})
