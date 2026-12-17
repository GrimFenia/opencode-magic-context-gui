# Psychoscript host notes (OpenCode 2.6.1)

Findings from the Task 0 spike, 2026-12-17. The server half was tested on an isolated `opencode-cli serve` 2.6.1 (separate config, data and port). The GUI half has not been tested yet: it needs Desktop and a person to approve the permission prompt.

## Server part (verified)

- **Config entry with options:** `{ "package": "<name or path>", "options": { "storageDir": "..." } }` inside `plugins`. The v1 tuple form `["name", { ... }]` is rejected as "malformed recognized value" and the plugin is skipped.
- **`ctx.options`** contains exactly the `options` object from that entry.
- **One instance per location:** `setup` runs once for every location (workspace folder) the server boots, and `ctx.location.directory` is that folder.
- **HTTP route:** `POST /api/rpc/<rpcId>/<method>?location[directory]=<abs dir>` with body `{ "input": ... }`. The reply is `200 { "output": <handler return value> }`; the HTTP layer wraps the output.
- **Location routing:** a call with `location[directory]` runs in that folder's instance, so `ctx.location.directory` equals the requested folder. Without a location it uses the server's default folder.
- **New or reloaded location:** the first request for a folder that hasn't booted yet, and the first ~0.5 s after `location/reload`, return `400 { "type": "rpc.unavailable" }` while plugin setup finishes. The same request succeeds a moment later.
- **Errors:** missing input → `400 rpc.invalid_input`, unknown method → `400 rpc.method_not_found`, RPC not registered → `400 rpc.unavailable`.
- **`setup`** can `await ctx.rpc.register(...)` and return nothing; the registration is scoped to the plugin.

## Consequences for the plan

- `toSnapshotResult` accepts both `json = { output: X }` and `json = X`, because it is still unconfirmed whether `Server.RpcAsync` unwraps `output` before setting `res.json`.
- `rpc.unavailable` is transient: the store keeps the last good snapshot and retries on the next tick. It does not switch straight to "off".
- The README's custom-storage section must use the `{ package, options }` form.

## GUI part (verified in Desktop 2.6.1)

- **`Server.RpcAsync` reply:** `res.json` is the HTTP body, so the handler's value is at `res.json.output` (`{ ok: true, status: 200, json: { output: X }, text }`). A missing RPC gives `{ ok: false, status: 400, json: { type: "rpc.unavailable", ... }, error }`.
- **Location routing from the GUI:** `RpcAsync(..., { directory: props.directory })` ran in the session folder's server-part instance (about 12 ms).
- **`require`:** both `require("./lib/x")` and `require("@self/lib/x")` load files from subfolders of `gui/`.
- **Timers:** the window half has both `setTimeout` and `task.delay`.
- **Ids:** the `plugin.toml` `id` (`mc-gui-spike-ui`) differed from the server part's id (`mc-gui-spike`) and the RPC still worked; RPCs are addressed by RPC id only.
- **`session.header` props:** `active: true`, `compact: false` in a normal-width window; `view.dark` is reported.

## Still open

- Whether the approval prompt listed `server-write` (the GUI loaded and the RPC call succeeded, so it was granted or not gated).
