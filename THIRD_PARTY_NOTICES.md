# Third-party notices

## Magic Context (`@cortexkit/opencode-magic-context`)

This project is an independent companion plugin; it is not affiliated with or endorsed by CortexKit.
It does not bundle or import any Magic Context code at runtime. It talks to Magic Context's local
RPC server over loopback HTTP.

The following parts are adapted from Magic Context (https://github.com/cortexkit/magic-context):

- `src/gui/format.ts`: the user-facing failure messages and codes (`MC-…`), adapted from
  `src/shared/user-facing-codes.ts`, and the sidebar formatting rules from `src/tui/slots/sidebar-content.tsx`.
- `src/gui/rpc-bridge.ts`: the project-directory normalization/hashing and RPC port-file discovery
  rules, re-implemented to match `src/shared/project-directory-key.ts`, `rpc-utils.ts` and `rpc-client.ts`.
- `src/gui/palette.ts`: the 9-category color palette of the TUI sidebar.

Magic Context is licensed under the MIT License:

```
MIT License

Copyright (c) 2025 Ufuk Altinok

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Bundled code

The published bundle (`dist/gui-experimental.cjs`) contains only this project's code. `effect`,
`solid-js` and `@opencode/plugin` are provided by OpenCode Desktop at runtime and are not bundled.
