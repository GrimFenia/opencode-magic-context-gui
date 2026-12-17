export const MagicContextGuiRpc = {
  id: "magic-context-gui",
  methods: {
    getSidebarSnapshot: {
      input: {
        type: "object",
        properties: {
          sessionId: { type: "string" },
          directory: { type: "string" },
        },
        required: ["sessionId", "directory"],
        additionalProperties: false,
      },
      output: { type: "object" },
    },
  },
  events: {},
} as const
