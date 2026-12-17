"use strict"

/**
 * Proportional colored composition bar: non-zero segments share the full width.
 * `ui` is passed in (never required here) so tests can use a fake.
 *
 * @param {UiLibrary} ui `@opencode/ui`
 * @param {Array<{ key: string, label: string, tokens: number, color: string, pct: string }>} segments
 * @param {{ height: number, width?: number | "full", highlight?: string | null, onHover?: (key: string | null) => void, help?: (seg: any) => string }} opts
 */
function tokenBar(ui, segments, opts) {
  const height = opts.height
  const radius = Math.max(1, Math.round(height / 2))
  const total = segments.reduce((sum, seg) => sum + (seg.tokens > 0 ? seg.tokens : 0), 0)
  const label = segments.map((seg) => `${seg.label} ${seg.pct}%`).join(", ") || "No context tokens"

  const children = total > 0
    ? segments
        .filter((seg) => seg.tokens > 0)
        .map((seg) => {
          /** @type {Record<string, any>} */
          const props = {
            key: seg.key,
            w: 0,
            h: "full",
            // grow as a share of 1000 keeps the flex weights small and proportional
            grow: Math.max(1, Math.round((seg.tokens / total) * 1000)),
            shrink: true,
            fill: ui.hex(seg.color),
            opacity: opts.highlight && opts.highlight !== seg.key ? 0.35 : 1,
          }
          if (opts.help) props.help = opts.help(seg)
          if (opts.onHover) {
            const onHover = opts.onHover
            props.onHover = (event) => onHover(event && event.entered ? seg.key : null)
          }
          return ui.box(props)
        })
    : []

  return ui.row(
    {
      w: opts.width === undefined ? "full" : opts.width,
      h: height,
      radius,
      clip: radius,
      fill: "surface-3",
      role: "img",
      label,
    },
    children,
  )
}

module.exports = { tokenBar }
