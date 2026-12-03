import { createMemo, createSignal, For, Index, Match, Show, Switch, type JSX } from "solid-js"
import type { MountedSession } from "@opencode/plugin/gui"
import type { GuiEnv } from "../env"
import { compactionOffSidebarRows, compactTokens, hygieneValue, relativeTime } from "../format"
import { buildBarSegments, buildTokenSegments, pressureTone, type CategoryKey } from "../palette"
import type { SidebarSnapshot } from "../types"
import { collectWarnings, pressureLabel, resolveAvailability } from "../view-model"
import { RecompProgress } from "./RecompProgress"
import { TokenBar } from "./TokenBar"

export {
  buildHeaderSummary,
  collectWarnings,
  resolveAvailability,
  type AvailabilityKind,
  type HeaderSummary,
  type PanelWarning,
} from "../view-model"

function Row(props: { label: string; children: JSX.Element; tone?: string }) {
  return (
    <div class="mc-gui-row">
      <span class="mc-gui-row__label">{props.label}</span>
      <span class={`mc-gui-row__value mc-gui-num${props.tone ? ` mc-gui-tone-${props.tone}` : ""}`}>{props.children}</span>
    </div>
  )
}

function Section(props: { title: string; children: JSX.Element }) {
  return (
    <section class="mc-gui-section">
      <h3 class="mc-gui-section__title">{props.title}</h3>
      {props.children}
    </section>
  )
}

function StateNote(props: { title: string; body: string; children?: JSX.Element }) {
  return (
    <div class="mc-gui-state">
      <div class="mc-gui-state__title">{props.title}</div>
      <div class="mc-gui-muted">{props.body}</div>
      {props.children}
    </div>
  )
}

export interface ContextPanelProps {
  env: GuiEnv
  session: MountedSession
}

/** Full Magic Context overview (port of the TUI sidebar). */
export function ContextPanel(props: ContextPanelProps) {
  const { ctx } = props.env
  const [hover, setHover] = createSignal<CategoryKey | null>(null)

  const entry = () => props.env.entry(props.session.key)
  const snap = () => entry().snapshot
  const availability = () =>
    resolveAvailability({ platform: ctx.app.platform, local: props.session.server.local, entry: entry() })
  const compact = () => ctx.stores.prefs.value?.compact === true
  const toggleCompact = () =>
    ctx.stores.prefs.update((draft) => {
      draft.compact = !draft.compact
    })
  const refresh = () => {
    void props.env.store.refresh(props.env.target(props.session), { force: true })
  }

  // Memoized + rendered with <Index> so periodic refreshes update rows in place (no hover flicker).
  const legend = createMemo(() => buildTokenSegments(snap(), props.env.mode()))
  const bar = createMemo(() => buildBarSegments(legend()))
  const nativeCompaction = () => snap()?.compaction_enabled === false

  return (
    <div class={`mc-gui-panel mc-gui-${props.env.mode()}`}>
      <header class="mc-gui-panel__header">
        <span class="mc-gui-panel__title">{ctx.t("panel.title")}</span>
        <Show when={availability() === "ready" || availability() === "empty"}>
          <ctx.ui.IconButton
            icon={compact() ? "expand" : "collapse"}
            label={compact() ? ctx.t("action.expanded") : ctx.t("action.compact")}
            pressed={compact()}
            size="small"
            onClick={toggleCompact}
          />
        </Show>
        <Show when={availability() !== "web" && availability() !== "remote"}>
          <ctx.ui.IconButton
            icon="refresh"
            label={ctx.t("action.refresh")}
            size="small"
            busy={entry().loading}
            onClick={refresh}
          />
        </Show>
      </header>

      <Switch>
        <Match when={availability() === "web"}>
          <StateNote title={ctx.t("state.webTitle")} body={ctx.t("state.webBody")} />
        </Match>
        <Match when={availability() === "remote"}>
          <StateNote title={ctx.t("state.remoteTitle")} body={ctx.t("state.remoteBody")} />
        </Match>
        <Match when={availability() === "loading"}>
          <StateNote title={ctx.t("state.loading")} body="" />
        </Match>
        <Match when={availability() === "unavailable"}>
          <StateNote title={ctx.t("state.unavailableTitle")} body={ctx.t("state.unavailableBody")}>
            <Show when={entry().message}>
              <div class="mc-gui-muted mc-gui-note">{entry().message}</div>
            </Show>
            <ctx.ui.Button size="small" icon="refresh" onClick={refresh}>
              {ctx.t("action.retry")}
            </ctx.ui.Button>
          </StateNote>
        </Match>
        <Match when={snap()}>
          {(s) => (
            <div class="mc-gui-panel__body">
              <Index each={collectWarnings(s())}>
                {(w) => <div class={`mc-gui-banner mc-gui-banner--${w().tone}`}>{w().text}</div>}
              </Index>

              <Show when={s().dreamerProgress}>
                {(d) => (
                  <div class="mc-gui-banner mc-gui-banner--accent">
                    Dreamer {d().task}: {d().processed}/{d().total} processed
                  </div>
                )}
              </Show>

              <Show
                when={s().inputTokens > 0}
                fallback={<div class="mc-gui-muted mc-gui-card">{ctx.t("state.emptyTokens")}</div>}
              >
                <div class="mc-gui-card">
                  <div class="mc-gui-pressure">
                    <span class={`mc-gui-pressure__main mc-gui-num mc-gui-tone-${pressureTone(s())}`}>
                      {nativeCompaction() ? `Context: ${pressureLabel(s())} · native compaction` : pressureLabel(s())}
                    </span>
                    <span class={`mc-gui-num mc-gui-tone-${pressureTone(s())}`}>
                      {compactTokens(s().inputTokens)} / {compactTokens(s().contextLimit)}
                    </span>
                  </div>
                  <TokenBar segments={bar()} variant="full" highlight={hover()} onHover={setHover} />
                  <Show when={!compact()}>
                    <div class="mc-gui-legend" onMouseLeave={() => setHover(null)}>
                      <Index each={legend()}>
                        {(seg) => (
                          <div
                            class="mc-gui-legend__row"
                            classList={{ "mc-gui-legend__row--hl": hover() === seg().key }}
                            onMouseEnter={() => setHover(seg().key)}
                          >
                            <span class="mc-gui-legend__name">
                              <span class="mc-gui-swatch" style={{ "background-color": seg().color }} />
                              <span style={{ color: seg().labelColor }}>{seg().label}</span>
                            </span>
                            <span class="mc-gui-num">
                              {compactTokens(seg().tokens)} ({seg().pct}%)
                            </span>
                          </div>
                        )}
                      </Index>
                    </div>
                  </Show>
                  <Show when={s().tailHygiene}>
                    {(h) => (
                      <Row label="Hygiene" tone={h().evaluable ? undefined : "warning"}>
                        {hygieneValue(h())}
                      </Row>
                    )}
                  </Show>
                </div>
              </Show>

              <Show when={compact()} fallback={<ExpandedSections snapshot={s()} />}>
                <CompactSummary snapshot={s()} />
              </Show>
            </div>
          )}
        </Match>
      </Switch>
    </div>
  )
}

function CompactSummary(props: { snapshot: SidebarSnapshot }) {
  const s = () => props.snapshot
  return (
    <div class="mc-gui-section">
      <Show
        when={s().compaction_enabled !== false}
        fallback={
          <For each={compactionOffSidebarRows(s())}>{(row) => <Row label={row.label}>{row.value}</Row>}</For>
        }
      >
        <Row label="Historian" tone={s().historianRunning ? "warning" : "muted"}>
          {s().historianRunning ? "comparting ⟳" : "idle"}
        </Row>
        <Show when={s().dreamerProgress}>
          {(d) => (
            <Row label="Dreamer" tone="accent">
              {d().task} {d().processed}/{d().total}
            </Row>
          )}
        </Show>
        <Row label="Memories" tone="accent">
          {s().memoryCount}
        </Row>
        <Row label="Status">
          C:{s().compartmentCount} Q:{s().pendingOpsCount} N:{s().sessionNoteCount}
        </Row>
        <Show when={s().recompProgress}>{(p) => <RecompProgress progress={p()} />}</Show>
      </Show>
    </div>
  )
}

function ExpandedSections(props: { snapshot: SidebarSnapshot }) {
  const s = () => props.snapshot
  const native = () => s().compaction_enabled === false
  const showStatus = () =>
    native() || s().pendingOpsCount > 0 || s().sessionNoteCount > 0 || s().readySmartNoteCount > 0
  const backlog = () =>
    Object.entries(s().dreamerBacklog ?? {}).filter(([, v]) => v && (v.pending > 0 || v.total > 0))

  return (
    <>
      <Show when={!native()}>
        <Section title="Historian">
          <Row label="Status" tone={s().historianRunning ? "warning" : "muted"}>
            {s().historianRunning ? "comparting ⟳" : "idle"}
          </Row>
          <Row label="Compartments">{s().compartmentCount}</Row>
          <Show when={s().recompProgress}>{(p) => <RecompProgress progress={p()} />}</Show>
        </Section>
      </Show>

      <Section title="Memory">
        <Row label="Memories" tone="accent">
          {s().memoryCount}
        </Row>
        <Show when={s().memoryBlockCount > 0}>
          <Row label="Injected">{s().memoryBlockCount}</Row>
        </Show>
      </Section>

      <Show when={showStatus()}>
        <Section title="Status">
          <Show
            when={!native()}
            fallback={
              <>
                <Row label="Notes">{s().sessionNoteCount}</Row>
                <Show when={(s().archivedCompartmentCount ?? 0) > 0}>
                  <Row label="Archived compartments">{s().archivedCompartmentCount}</Row>
                </Show>
              </>
            }
          >
            <Show when={s().pendingOpsCount > 0}>
              <Row label="Queue" tone="warning">
                {s().pendingOpsCount} pending
              </Row>
            </Show>
            <Show when={s().sessionNoteCount > 0}>
              <Row label="Notes">{s().sessionNoteCount}</Row>
            </Show>
            <Show when={s().readySmartNoteCount > 0}>
              <Row label="Smart Notes" tone="accent">
                {s().readySmartNoteCount} ready
              </Row>
            </Show>
          </Show>
        </Section>
      </Show>

      <Show when={s().lastDreamerRunAt != null || s().dreamerProgress}>
        <Section title="Dreamer">
          <Show when={s().dreamerProgress}>
            {(d) => (
              <Row label="Current" tone="accent">
                {d().task} {d().processed}/{d().total}
              </Row>
            )}
          </Show>
          <Show when={s().lastDreamerRunAt}>{(at) => <Row label="Last run">{relativeTime(at())}</Row>}</Show>
          <For each={backlog()}>
            {([task, v]) => (
              <Row label={task} tone={v.pending > 0 ? "warning" : undefined}>
                {v.pending}/{v.total}
              </Row>
            )}
          </For>
        </Section>
      </Show>

      <Show when={s().totalInputTokens != null}>
        <Section title="Stats">
          <Row label="Total tokens">{compactTokens(s().totalInputTokens ?? 0)}</Row>
        </Section>
      </Show>
    </>
  )
}

