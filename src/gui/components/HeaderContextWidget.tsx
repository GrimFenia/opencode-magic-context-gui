import { Match, Show, Switch } from "solid-js"
import type { MountedSession } from "@opencode/plugin/gui"
import type { GuiEnv } from "../env"
import { buildHeaderSummary } from "../view-model"
import { TokenBar } from "./TokenBar"

export interface HeaderContextWidgetProps {
  env: GuiEnv
  session: MountedSession
  compact: boolean
}

/** `session.header` pill: colored mini-bar + pressure readout + status dot. */
export function HeaderContextWidget(props: HeaderContextWidgetProps) {
  const { ctx } = props.env
  const entry = () => props.env.entry(props.session.key)
  const summary = () => {
    const snap = entry().snapshot
    return snap ? buildHeaderSummary(snap, props.env.mode()) : null
  }
  const offline = () => entry().status === "unavailable" && !entry().snapshot
  const toggle = () => ctx.layout.toggle(props.env.panelKey, props.session)

  const tooltip = () => {
    const s = summary()
    if (offline()) return ctx.t("header.offTooltip")
    if (!s) return ctx.t("state.loading")
    if (s.empty) return ctx.t("header.emptyTooltip")
    return [...s.tooltip, ctx.t("header.clickHint")].join("\n")
  }

  return (
    <Show when={ctx.app.platform === "desktop" && props.session.server.local}>
      <ctx.ui.Tooltip value={<span class="mc-gui-tooltip">{tooltip()}</span>} placement="bottom">
        <button
          type="button"
          class={`mc-gui-pill mc-gui-${props.env.mode()}`}
          classList={{ "mc-gui-pill--compact": props.compact }}
          aria-label={ctx.t("command.toggle")}
          onClick={toggle}
        >
          <Switch fallback={<TokenBar segments={[]} variant="compact" />}>
            <Match when={offline()}>
              <span class="mc-gui-muted">{ctx.t("header.off")}</span>
            </Match>
            <Match when={summary()}>
              {(s) => (
                <>
                  <TokenBar segments={s().segments} variant="compact" />
                  <span class={`mc-gui-pill__pressure mc-gui-num mc-gui-tone-${s().empty ? "muted" : s().tone}`}>
                    {s().pressureLabel}
                  </span>
                  <Show when={!s().empty && !props.compact}>
                    <span class="mc-gui-pill__tokens mc-gui-num mc-gui-muted">{s().tokensLabel}</span>
                  </Show>
                  <Show when={s().alert}>
                    {(alert) => <span class={`mc-gui-dot mc-gui-bg-${alert()}`} />}
                  </Show>
                  <Show when={!s().alert && s().activity}>
                    <span class="mc-gui-dot mc-gui-dot--pulse mc-gui-bg-warning" />
                  </Show>
                </>
              )}
            </Match>
          </Switch>
        </button>
      </ctx.ui.Tooltip>
    </Show>
  )
}
