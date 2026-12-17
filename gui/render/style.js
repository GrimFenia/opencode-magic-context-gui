"use strict"

/** Maps a view-model tone to a semantic text color. */
function toneColor(tone) {
  switch (tone) {
    case "error":
      return "status-danger"
    case "warning":
      return "status-warning"
    case "muted":
      return "text-weak"
    case "accent":
      return "text-interactive"
    default:
      return "text-base"
  }
}

/** Status-dot fill for an alert tone. */
function dotFill(tone) {
  return tone === "error" ? "status-danger" : "status-warning"
}

module.exports = { toneColor, dotFill }
