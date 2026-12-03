import { Index, Show } from "solid-js"
import { compactTokens } from "../format"
import type { CategoryKey, TokenSegment } from "../palette"

export interface TokenBarProps {
  segments: readonly TokenSegment[]
  variant: "compact" | "full"
  /** Key of the highlighted category (legend hover), if any. */
  highlight?: CategoryKey | null
  onHover?: (key: CategoryKey | null) => void
}

/** Proportional colored composition bar: non-zero segments fill 100% of the width. */
export function TokenBar(props: TokenBarProps) {
  return (
    <div
      class="mc-gui-bar"
      classList={{
        "mc-gui-bar--compact": props.variant === "compact",
        "mc-gui-bar--full": props.variant === "full",
        "mc-gui-bar--dim": !!props.highlight,
      }}
      role="img"
      aria-label={props.segments.map((s) => `${s.label} ${s.pct}%`).join(", ") || "No context tokens"}
      onMouseLeave={() => props.onHover?.(null)}
    >
      <Show when={props.segments.length > 0} fallback={<div class="mc-gui-bar__empty" />}>
        {/* <Index>: refreshes update segments in place instead of rebuilding them. */}
        <Index each={props.segments}>
          {(seg) => (
            <div
              class="mc-gui-bar__seg"
              classList={{ "mc-gui-bar__seg--hl": props.highlight === seg().key }}
              style={{ "flex-grow": String(seg().tokens), "background-color": seg().color }}
              title={props.variant === "full" ? `${seg().label}: ${compactTokens(seg().tokens)} (${seg().pct}%)` : undefined}
              onMouseEnter={() => props.onHover?.(seg().key)}
            />
          )}
        </Index>
      </Show>
    </div>
  )
}
