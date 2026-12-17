import type { SessionSnapshotEntry } from "./snapshot-store"

/**
 * A `session.header` pill for a session the window is not routed to reads an idle
 * entry nothing else fetches. Only that case needs a fetch from the render path;
 * loading/ok/unavailable/remote entries are already owned by the store.
 */
export function shouldFetchForHeader(entry: Pick<SessionSnapshotEntry, "status">): boolean {
  return entry.status === "idle"
}
