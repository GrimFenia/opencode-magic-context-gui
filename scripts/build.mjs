import { build } from "esbuild"
import { writeFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"

export async function buildServer() {
  await build({
    entryPoints: ["src/server/index.ts"],
    outfile: "dist/server.js",
    format: "esm",
    platform: "node",
    target: "node20",
    bundle: true,
    packages: "external",
  })
}

export const coreBuildOptions = {
  entryPoints: ["src/core/index.ts"],
  outfile: "gui/lib/core.js",
  format: "cjs",
  platform: "neutral",
  target: "es2022",
  bundle: true,
  legalComments: "none",
}

export async function buildCore() {
  await build(coreBuildOptions)
  // The package root is "type": "module"; mark this directory CommonJS so Node can load core.js too.
  await writeFile("gui/lib/package.json", '{\n  "type": "commonjs"\n}\n')
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const target = process.argv[2]
  if (target === undefined) {
    await buildServer()
    await buildCore()
  } else if (target === "server") {
    await buildServer()
  } else if (target === "core") {
    await buildCore()
  } else {
    console.error(`unknown build target: ${target}`)
    process.exit(1)
  }
}
