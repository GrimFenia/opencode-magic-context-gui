# opencode-magic-context-gui

> **Unofficial community plugin.** Not made, affiliated with or endorsed by CortexKit or the Magic Context
> project, nor by OpenCode. Please report problems [here](https://github.com/GrimFenia/opencode-magic-context-gui/issues),
> not to the Magic Context issue tracker.

An unofficial Desktop view of [Magic Context](https://github.com/cortexkit/magic-context)'s colored context overview,
inside **OpenCode Desktop**.

Magic Context shows a live, color-coded context breakdown in OpenCode's terminal UI. OpenCode Desktop has no
equivalent, so you have to open the built-in Context tab, which doesn't know about Magic Context's
compartments, memories, Historian or execute threshold. This plugin adds:

- **A header pill** in every local session: a colored mini-bar of the context breakdown, pressure against the
  execute threshold (`42.3% / 65%`) and tokens used (`85K/200K`). A dot shows while Historian, Dreamer or a
  recompaction runs, or when there are warnings. Click it to open the panel.
- **A Magic Context side panel**: the full TUI sidebar. It has a large colored bar with a hover-linked legend,
  tail hygiene, Historian with live Recomp/Upgrade/Embed/Wrapup progress, Memory, Queue and notes, Dreamer,
  stats and warnings, plus a compact view and a refresh button.

![Header pill and Magic Context panel](docs/screenshot.png)

## Requirements

- OpenCode Desktop **2.4.3 or newer** (uses the experimental GUI plugin API, `./gui-experimental`).
- [`@cortexkit/opencode-magic-context`](https://github.com/cortexkit/magic-context) installed and enabled.
  Tested with 0.49.x.
- Windows, macOS or Linux.

## Install

**1. Add the plugin**, with either option:

- **Terminal** (if the `opencode` CLI is installed):

  ```sh
  opencode plugin add opencode-magic-context-gui@latest
  ```

- **Config file:** open your global OpenCode config and add the package to `plugins`, next to Magic Context.
  The file is `~/.config/opencode/opencode.json` on macOS and Linux, and
  `%USERPROFILE%\.config\opencode\opencode.json` on Windows (or `opencode.jsonc`, if that's what you have).

  ```jsonc
  {
    "plugins": [
      "@cortexkit/opencode-magic-context@latest",
      "opencode-magic-context-gui@latest"
    ]
  }
  ```

**2. Restart OpenCode Desktop.** It downloads the plugin on startup. Open a session: the colored pill appears
in the session header. Click it, or press `Mod+Shift+M`, to open the panel.

`@latest` keeps the plugin up to date: OpenCode checks for new versions on startup and every 24 hours. A bare
`opencode-magic-context-gui` stays on the version it first installed (`opencode plugin update` updates it).

You can turn the plugin off or reload it in **Settings › Extensions › Plugins**. To remove it, delete the entry
from `plugins`, or run `opencode plugin remove opencode-magic-context-gui@latest`.
### From source

```sh
git clone https://github.com/GrimFenia/opencode-magic-context-gui.git
cd opencode-magic-context-gui
npm install
npm run build
```

Then add the absolute path of the cloned folder to `plugins`, for example
`"/home/you/src/opencode-magic-context-gui"` or `"C:\\src\\opencode-magic-context-gui"`.
Desktop reloads the plugin each time you rebuild.

## Use

| Where | What |
|---|---|
| Session header pill | Glance at pressure and composition. Hover for a summary. Click to toggle the panel. |
| `Mod+Shift+M` (Cmd on macOS, Ctrl elsewhere) | **Toggle Magic Context** command. You can rebind it in Settings › Shortcuts. |
| Side panel `+` menu | **Magic Context** opens the panel tab. |
| Panel header | Switch between compact and expanded views, or refresh now. |

Colors match the TUI: System, Docs, Compartments, Facts, Memories, User Profile, Conversation, Tool Calls,
Tool Defs. Pressure turns amber at 65% and red at 80%.

## How it works

The plugin is read-only and does not modify Magic Context.

- Its main-process part finds Magic Context's local RPC server through the port files Magic Context writes
  (`~/.local/share/cortexkit/magic-context/rpc/<project-hash>/port-*.json`, or `$XDG_DATA_HOME` /
  `$MAGIC_CONTEXT_STORAGE_DIR` when set). It checks them with `GET /health` and reads
  `POST /rpc/sidebar-snapshot` over `127.0.0.1`. This is the same data the TUI sidebar shows.
- It never connects to Magic Context's `/ws` endpoint, so it can't interfere with TUI dialogs and toasts.
  It never reads Magic Context's database and never starts other processes.
- It refreshes after messages and status changes, every 1.2s while a recompaction runs, and every 5s while the
  window is visible. The last good snapshot is kept for up to 5 minutes, so the bar doesn't blank out on
  short errors.
- Nothing leaves your machine.

## Limitations

- **Experimental host API.** OpenCode Desktop's GUI plugin API may change between releases.
- **Internal Magic Context interface.** The RPC methods and port-file layout are internal to Magic Context, not
  a public API. A Magic Context update could break the plugin until it is updated here. Please open an issue if
  that happens.
- **Local servers only.** Sessions on remote OpenCode servers show a short note instead of data. The browser
  version of OpenCode isn't supported.
- **Read-only.** There's no `/ctx-recomp`, flush or other actions. Use Magic Context's commands for those.

## Troubleshooting

- **The pill says `MC · off`.** No Magic Context server was found for this session's folder. Check that Magic
  Context is in `plugins` and that its TUI sidebar or `/ctx-status` works. Then click the pill and use **Retry**.
- **No pill or panel at all.** Check **Settings › Extensions › Plugins** for a load error, and that your Desktop
  is 2.4.3 or newer.

## Related projects

- [Magic Context](https://github.com/cortexkit/magic-context) itself, including its standalone companion
  desktop app for browsing Magic Context data outside OpenCode.
- [opencode-context-indicator](https://github.com/VladSmr/opencode-context-indicator) is a general context
  indicator with a Desktop panel. It estimates context from OpenCode's own data and has no Magic Context
  categories or status.

## Development

```sh
npm install
npm run check      # typecheck + tests + build
npm test           # vitest
npm run build      # dist/gui-experimental.cjs
```

Point `plugins` at your checkout to try changes live. Desktop reloads the GUI on every rebuild.

### Releasing

`npm publish` builds a fresh `dist/` first: `prepack` runs `npm run check`. `dist/` is git-ignored but listed in
`files`, so it ships in the npm package.

- **Manually:** run `npm login`, then `npm publish --access public`.
- **From GitHub:** publish a GitHub release tagged `vX.Y.Z` that matches `package.json`.
  `.github/workflows/release.yml` publishes with npm trusted publishing and provenance. This needs a one-time
  setup on npmjs.com.

## License

MIT © GrimFenia. Parts are adapted from Magic Context (MIT © Ufuk Altinok). See
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). This is an unofficial project, not affiliated with or endorsed by CortexKit, Magic Context or OpenCode.
