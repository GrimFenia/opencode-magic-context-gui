// @ts-expect-error plain .mjs build script
import { buildCore, buildServer } from "../scripts/build.mjs"

// Build the artifacts once, before any test worker starts, so tests only read them.
export default async function setup() {
  await buildServer()
  await buildCore()
}
