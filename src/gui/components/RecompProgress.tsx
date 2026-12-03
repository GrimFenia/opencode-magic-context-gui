import { Show } from "solid-js"
import type { RecompProgress as RecompProgressData } from "../types"
import { recompView } from "../view-model"

/** Live Recomp / Upgrade / Embed / Wrapup progress block. */
export function RecompProgress(props: { progress: RecompProgressData }) {
  const view = () => recompView(props.progress)
  const isEmbed = () => props.progress.kind === "embed"
  return (
    <div class="mc-gui-recomp">
      <div class="mc-gui-row">
        <span class="mc-gui-row__label">{view().verb}</span>
        <span class={`mc-gui-row__value mc-gui-tone-${view().statusTone}`}>
          {view().active ? view().activeLabel : view().statusLabel}
        </span>
      </div>
      <div class="mc-gui-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={view().percent}>
        <div
          class={`mc-gui-progress__fill mc-gui-bg-${view().statusTone}`}
          style={{ width: `${view().percent}%` }}
        />
      </div>
      <div class="mc-gui-row mc-gui-row--sub">
        <span class="mc-gui-muted">
          {props.progress.processedMessages}/{props.progress.totalMessages} messages
        </span>
        <span class="mc-gui-muted mc-gui-num">{view().percent}%</span>
      </div>
      <Show when={view().active && props.progress.note}>
        <div class="mc-gui-muted mc-gui-note">{props.progress.note}</div>
      </Show>
      <div class="mc-gui-row mc-gui-row--sub">
        <span class="mc-gui-muted">{isEmbed() ? "Embedded" : "Compartments"}</span>
        <span class="mc-gui-num">
          {isEmbed()
            ? props.progress.processedMessages
            : `${props.progress.compartmentsCreated} · pass ${props.progress.passCount}`}
        </span>
      </div>
      <Show when={view().reason}>
        <div class={`mc-gui-note mc-gui-tone-${view().statusTone}`}>{view().reason}</div>
      </Show>
    </div>
  )
}
