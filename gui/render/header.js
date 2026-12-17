"use strict"

const core = require("../lib/core")
const { tokenBar } = require("./bar")
const { dotFill, toneColor } = require("./style")

const BAR_WIDTH = 64
const BAR_HEIGHT = 6

/** @param {UiLibrary} ui */
function dot(ui, fill, label, pulse) {
  /** @type {Record<string, any>} */
  const props = { w: 6, h: 6, radius: 3, fill, role: "status", label }
  if (pulse) props.loop = "blink:1.2:0.35"
  return ui.box(props)
}

function staleLine(t, entry) {
  return t("state.stale", { message: entry.message || t("state.staleUnknown") })
}

/**
 * The `session.header` pill: mini bar, pressure, tokens and a status dot.
 * `ui` is passed in (never required here) so tests can use a fake.
 *
 * @param {UiLibrary} ui `@opencode/ui`
 * @param {any} entry a `SessionSnapshotEntry`
 * @param {{ dark: boolean, isLocal: boolean, compact?: boolean, onPress: () => void, t: (key: string, args?: Record<string, any>) => string }} ctx
 */
function renderHeader(ui, entry, ctx) {
  const t = ctx.t
  const snap = entry.snapshot
  const offline = entry.status === "unavailable" && !snap

  /** @type {any[]} */
  let children
  /** @type {string[]} */
  let tooltip

  if (offline) {
    // R1: "remote" only when the server is not local AND the RPC is unavailable.
    children = [ui.text(ctx.isLocal ? t("state.off") : t("state.remote"), { size: 12, color: "text-weak", noWrap: true })]
    tooltip = ctx.isLocal
      ? [t("header.offTooltip"), t("state.unavailable.hint")]
      : [t("state.remoteTitle"), t("state.remoteBody")]
    if (entry.message) tooltip.push(entry.message)
  } else if (!snap) {
    children = [tokenBar(ui, [], { height: BAR_HEIGHT, width: BAR_WIDTH })]
    tooltip = [t("state.loading")]
  } else {
    const s = core.buildHeaderSummary(snap, ctx.dark ? "dark" : "light")
    children = [
      tokenBar(ui, s.segments, { height: BAR_HEIGHT, width: BAR_WIDTH }),
      ui.text(s.pressureLabel, {
        size: 12,
        weight: "medium",
        tabular: true,
        noWrap: true,
        color: s.empty ? "text-weak" : toneColor(s.tone),
      }),
    ]
    if (!s.empty && !ctx.compact) {
      children.push(ui.text(s.tokensLabel, { size: 12, tabular: true, noWrap: true, color: "text-weak" }))
    }
    if (s.alert) children.push(dot(ui, dotFill(s.alert), s.alert, false))
    else if (entry.stale) children.push(dot(ui, "status-warning", "stale", false))
    else if (s.activity) children.push(dot(ui, "status-warning", "running", true))

    tooltip = s.empty ? [t("header.emptyTooltip")] : [...s.tooltip, t("header.clickHint")]
    if (entry.stale) tooltip.unshift(staleLine(t, entry))
  }

  const trigger = ui.row(
    {
      gap: 6,
      px: 8,
      py: 2,
      radius: 8,
      align: "center",
      hover: "surface-hover",
      press: "surface-press",
      role: "button",
      label: t("command.toggle"),
      onPress: () => ctx.onPress(),
    },
    children,
  )
  const content = ui.col(
    { gap: 2, maxW: 320 },
    tooltip.map((line) => ui.text(line, { size: 12, wrap: true })),
  )
  return ui.tooltip({ side: "bottom" }, [trigger, content])
}

module.exports = { renderHeader }
