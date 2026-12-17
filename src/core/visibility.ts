const HEADER_WINDOW_MS = 10_000

/** Tracks whether the UI is on screen: a recently rendered active header, or an open panel. */
export function createVisibilityTracker(now: () => number): {
  markHeader(active: boolean): void
  isVisible(panelOpen: boolean): boolean
} {
  let lastActive: number | null = null
  return {
    markHeader(active) {
      if (active) lastActive = now()
    },
    isVisible(panelOpen) {
      if (panelOpen) return true
      return lastActive !== null && now() - lastActive <= HEADER_WINDOW_MS
    },
  }
}
