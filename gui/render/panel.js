"use strict"

const core = require("../lib/core")
const { tokenBar } = require("./bar")
const { toneColor } = require("./style")

/** @type {UiTextProps} */
const LABEL = Object.freeze({ size: 12, color: "text-weak" })
/** @type {UiTextProps} */
const VALUE = Object.freeze({ size: 12, tabular: true })

/** @param {UiLibrary} ui */
function row(ui, label, value, tone, key) {
  return ui.row({ key, gap: 8, align: "center" }, [
    ui.text(label, { ...LABEL, truncate: true, shrink: true }),
    ui.spacer(),
    ui.text(String(value), { ...VALUE, color: tone ? toneColor(tone) : "text-base", noWrap: true }),
  ])
}

/** @param {UiLibrary} ui */
function section(ui, title, rows) {
  return ui.col({ gap: 4 }, [
    ui.text(title, { size: 11, weight: "semibold", color: "text-weaker" }),
    ...rows,
  ])
}

/** @param {UiLibrary} ui */
function note(ui, title, body, extra) {
  const children = [ui.text(title, { size: 13, weight: "semibold", color: "text-strong" })]
  if (body) children.push(ui.text(body, { size: 12, color: "text-weak", wrap: true }))
  return ui.col({ gap: 6 }, children.concat(extra || []))
}

/** @param {UiLibrary} ui */
function banner(ui, tone, text) {
  const fill = tone === "error" ? "status-danger-bg" : tone === "accent" ? "status-info-bg" : "status-warning-bg"
  const color = tone === "error" ? "status-danger" : tone === "accent" ? "status-info" : "status-warning"
  return ui.box({ pad: 8, radius: 6, fill }, [ui.text(text, { size: 12, color, wrap: true })])
}

/** @param {UiLibrary} ui */
function recompBlock(ui, progress) {
  const v = core.recompView(progress)
  const isEmbed = progress.kind === "embed"
  const fill = v.statusTone === "error" ? "status-danger" : v.statusTone === "muted" ? "text-weaker" : v.statusTone === "accent" ? "accent" : "status-warning"
  const children = [
    row(ui, v.verb, v.active ? v.activeLabel : v.statusLabel, v.statusTone),
    ui.row({ w: "full", h: 4, radius: 2, clip: 2, fill: "surface-3", role: "img", label: `${v.percent}%` }, [
      ui.box({ w: `${v.percent}%`, h: "full", fill }),
    ]),
    ui.row({ gap: 8 }, [
      ui.text(`${progress.processedMessages}/${progress.totalMessages} messages`, LABEL),
      ui.spacer(),
      ui.text(`${v.percent}%`, { ...LABEL, tabular: true }),
    ]),
  ]
  if (v.active && progress.note) children.push(ui.text(progress.note, { ...LABEL, wrap: true }))
  children.push(
    row(
      ui,
      isEmbed ? "Embedded" : "Compartments",
      isEmbed ? progress.processedMessages : `${progress.compartmentsCreated} · pass ${progress.passCount}`,
    ),
  )
  if (v.reason) children.push(ui.text(v.reason, { size: 12, color: toneColor(v.statusTone), wrap: true }))
  return ui.col({ gap: 4 }, children)
}

/** @param {UiLibrary} ui */
function compactSummary(ui, s) {
  if (s.compaction_enabled === false) {
    return ui.col({ gap: 4 }, core.compactionOffSidebarRows(s).map((r) => row(ui, r.label, r.value)))
  }
  const rows = [row(ui, "Historian", s.historianRunning ? "comparting ⟳" : "idle", s.historianRunning ? "warning" : "muted")]
  if (s.dreamerProgress) {
    const d = s.dreamerProgress
    rows.push(row(ui, "Dreamer", `${d.task} ${d.processed}/${d.total}`, "accent"))
  }
  rows.push(row(ui, "Memories", s.memoryCount, "accent"))
  rows.push(row(ui, "Status", `C:${s.compartmentCount} Q:${s.pendingOpsCount} N:${s.sessionNoteCount}`))
  if (s.recompProgress) rows.push(recompBlock(ui, s.recompProgress))
  return ui.col({ gap: 4 }, rows)
}

/** @param {UiLibrary} ui */
function expandedSections(ui, s) {
  const native = s.compaction_enabled === false
  const out = []

  if (!native) {
    const rows = [
      row(ui, "Status", s.historianRunning ? "comparting ⟳" : "idle", s.historianRunning ? "warning" : "muted"),
      row(ui, "Compartments", s.compartmentCount),
    ]
    if (s.recompProgress) rows.push(recompBlock(ui, s.recompProgress))
    out.push(section(ui, "Historian", rows))
  }

  const memory = [row(ui, "Memories", s.memoryCount, "accent")]
  if (s.memoryBlockCount > 0) memory.push(row(ui, "Injected", s.memoryBlockCount))
  out.push(section(ui, "Memory", memory))

  if (native || s.pendingOpsCount > 0 || s.sessionNoteCount > 0 || s.readySmartNoteCount > 0) {
    const rows = []
    if (native) {
      rows.push(row(ui, "Notes", s.sessionNoteCount))
      if ((s.archivedCompartmentCount || 0) > 0) rows.push(row(ui, "Archived compartments", s.archivedCompartmentCount))
    } else {
      if (s.pendingOpsCount > 0) rows.push(row(ui, "Queue", `${s.pendingOpsCount} pending`, "warning"))
      if (s.sessionNoteCount > 0) rows.push(row(ui, "Notes", s.sessionNoteCount))
      if (s.readySmartNoteCount > 0) rows.push(row(ui, "Smart Notes", `${s.readySmartNoteCount} ready`, "accent"))
    }
    out.push(section(ui, "Status", rows))
  }

  if (s.lastDreamerRunAt != null || s.dreamerProgress) {
    const rows = []
    if (s.dreamerProgress) {
      const d = s.dreamerProgress
      rows.push(row(ui, "Current", `${d.task} ${d.processed}/${d.total}`, "accent"))
    }
    if (s.lastDreamerRunAt) rows.push(row(ui, "Last run", core.relativeTime(s.lastDreamerRunAt)))
    for (const [task, v] of Object.entries(s.dreamerBacklog || {})) {
      if (v && (v.pending > 0 || v.total > 0)) {
        rows.push(row(ui, task, `${v.pending}/${v.total}`, v.pending > 0 ? "warning" : undefined, `backlog:${task}`))
      }
    }
    out.push(section(ui, "Dreamer", rows))
  }

  if (s.totalInputTokens != null) {
    out.push(section(ui, "Stats", [row(ui, "Total tokens", core.compactTokens(s.totalInputTokens || 0))]))
  }
  return out
}

/** @param {UiLibrary} ui */
function legend(ui, segments, state) {
  return ui.col(
    { gap: 2 },
    segments.map((seg) =>
      ui.row(
        {
          key: `legend:${seg.key}`,
          gap: 8,
          px: 4,
          py: 1,
          radius: 4,
          align: "center",
          fill: state.hovered === seg.key ? "surface-hover" : undefined,
          onHover: (event) => state.onHover(event && event.entered ? seg.key : null),
        },
        [
          ui.box({ w: 8, h: 8, radius: 2, fill: ui.hex(seg.color) }),
          ui.text(seg.label, { size: 12, color: ui.hex(seg.labelColor) }),
          ui.spacer(),
          ui.text(`${core.compactTokens(seg.tokens)} (${seg.pct}%)`, { ...VALUE, color: "text-weak" }),
        ],
      ),
    ),
  )
}

/** @param {UiLibrary} ui */
function body(ui, entry, state) {
  const t = state.t
  const s = entry.snapshot
  const mode = state.dark ? "dark" : "light"
  const out = []

  if (entry.stale) {
    out.push(
      ui.text(t("state.stale", { message: entry.message || t("state.staleUnknown") }), {
        size: 12,
        color: "status-warning",
        truncate: true,
        help: entry.message || undefined,
      }),
    )
  }

  for (const w of core.collectWarnings(s)) out.push(banner(ui, w.tone, w.text))
  if (s.dreamerProgress) {
    const d = s.dreamerProgress
    out.push(banner(ui, "accent", `Dreamer ${d.task}: ${d.processed}/${d.total} processed`))
  }

  if (s.inputTokens > 0) {
    const segs = core.buildTokenSegments(s, mode)
    const bar = core.buildBarSegments(segs)
    const tone = core.pressureTone(s)
    const native = s.compaction_enabled === false
    const card = [
      ui.row({ gap: 8, align: "center" }, [
        ui.text(native ? `Context: ${core.pressureLabel(s)} · native compaction` : core.pressureLabel(s), {
          size: 15,
          weight: "semibold",
          tabular: true,
          color: toneColor(tone),
        }),
        ui.spacer(),
        ui.text(`${core.compactTokens(s.inputTokens)} / ${core.compactTokens(s.contextLimit)}`, {
          ...VALUE,
          color: toneColor(tone),
        }),
      ]),
      tokenBar(ui, bar, {
        height: 10,
        highlight: state.hovered,
        onHover: state.onHover,
        help: (seg) => `${seg.label}: ${core.compactTokens(seg.tokens)} (${seg.pct}%)`,
      }),
    ]
    if (!state.compact) card.push(legend(ui, segs, state))
    if (s.tailHygiene) {
      const h = s.tailHygiene
      card.push(row(ui, "Hygiene", core.hygieneValue(h), h.evaluable ? undefined : "warning"))
    }
    out.push(ui.col({ gap: 8, pad: 10, radius: 8, fill: "surface-1" }, card))
  } else {
    out.push(ui.box({ pad: 10, radius: 8, fill: "surface-1" }, [ui.text(t("state.emptyTokens"), LABEL)]))
  }

  if (state.compact) out.push(compactSummary(ui, s))
  else out.push(...expandedSections(ui, s))
  return out
}

/**
 * The side panel: full-width bar, legend and Magic Context's sections.
 * `ui` is passed in (never required here) so tests can use a fake.
 *
 * @param {UiLibrary} ui `@opencode/ui`
 * @param {any} entry a `SessionSnapshotEntry`
 * @param {{ dark: boolean, isLocal: boolean, compact: boolean, hovered: string | null, refreshing?: boolean, onRefresh: () => void, onToggleCompact: () => void, onHover: (key: string | null) => void, t: (key: string, args?: Record<string, any>) => string }} state
 */
function renderPanel(ui, entry, state) {
  const t = state.t
  // Remote is only a reason when the RPC is unavailable (R1); the store always calls it.
  let availability = core.resolveAvailability({ platform: "desktop", local: true, entry })
  if (availability === "unavailable" && !state.isLocal) availability = "remote"

  const header = [ui.text(t("panel.title"), { size: 14, weight: "semibold", color: "text-strong" }), ui.spacer()]
  if (availability === "ready" || availability === "empty") {
    header.push(
      ui.iconButton({
        icon: state.compact ? "mc-expand" : "mc-collapse",
        label: state.compact ? t("action.expanded") : t("action.compact"),
        help: state.compact ? t("action.expanded") : t("action.compact"),
        pressed: state.compact,
        size: "small",
        variant: "ghost",
        onPress: () => state.onToggleCompact(),
      }),
    )
  }
  // Remote mode has nothing to refresh; background polls must not flicker the button.
  if (state.isLocal) {
    header.push(
      ui.iconButton({
        icon: "mc-refresh",
        label: t("action.refresh"),
        help: t("action.refresh"),
        size: "small",
        variant: "ghost",
        disabled: state.refreshing === true,
        onPress: () => state.onRefresh(),
      }),
    )
  }

  let content
  if (availability === "remote") {
    content = [note(ui, t("state.remoteTitle"), t("state.remoteBody"))]
  } else if (availability === "loading") {
    content = [ui.row({ gap: 8, align: "center" }, [ui.loader({ size: 14 }), ui.text(t("state.loading"), LABEL)])]
  } else if (availability === "unavailable") {
    const extra = [ui.text(t("state.unavailable.hint"), { size: 12, color: "text-weak", wrap: true })]
    if (entry.message) extra.push(ui.text(entry.message, { size: 11, color: "text-weaker", wrap: true, selectable: true }))
    extra.push(
      ui.button({ text: t("action.retry"), icon: "mc-refresh", size: "small", loading: state.refreshing === true, onPress: () => state.onRefresh() }),
    )
    content = [note(ui, t("state.unavailableTitle"), t("state.unavailableBody"), extra)]
  } else {
    content = body(ui, entry, state)
  }

  return ui.col({ w: "full", h: "full", scrollY: true }, [
    ui.col({ pad: 12, gap: 10 }, [ui.row({ gap: 4, align: "center" }, header), ...content]),
  ])
}

module.exports = { renderPanel }
