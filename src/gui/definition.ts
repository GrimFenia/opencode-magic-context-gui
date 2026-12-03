import { Schema } from "effect"
import { Plugin, Store } from "@opencode/plugin/gui"
import contextIcon from "./icons/context.svg?raw"

export const definition = Plugin.define({
  icons: {
    context: contextIcon,
  },
  stores: {
    prefs: Store.global(Schema.Struct({ compact: Schema.Boolean }), { compact: false }),
  },
  i18n: {
    en: {
      "panel.title": "Magic Context",
      "command.toggle": "Toggle Magic Context",
      "command.group": "View",
      "menu.open": "Magic Context",
      "action.refresh": "Refresh context snapshot",
      "action.compact": "Compact view",
      "action.expanded": "Expanded view",
      "action.retry": "Retry",
      "header.off": "MC · off",
      "header.offTooltip": "Magic Context server not detected for this workspace. Click to inspect.",
      "header.emptyTooltip": "Magic Context active (0 tokens). Click to toggle panel.",
      "header.clickHint": "Click to toggle Magic Context panel",
      "state.loading": "Loading Magic Context…",
      "state.unavailableTitle": "Magic Context unavailable",
      "state.unavailableBody": "Magic Context server not detected for this workspace.",
      "state.remoteTitle": "Remote server",
      "state.remoteBody": "Local Magic Context RPC is unavailable on remote servers.",
      "state.webTitle": "Desktop only",
      "state.webBody": "Magic Context GUI requires OpenCode Desktop.",
      "state.emptyTokens": "No context tokens yet",
    },
  },
})
