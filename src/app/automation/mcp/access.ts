/** The development server gives the page its token when it builds it. */
export const DEV_TOKEN =
  import.meta.env.DEV && typeof __KALKA_LOCAL_AUTOMATION_TOKEN__ === 'string'
    ? __KALKA_LOCAL_AUTOMATION_TOKEN__
    : null

/** How the app gets to the MCP server it last found or started. */
export const access = {
  token: DEV_TOKEN,
  /** What kept the last start from working, for the features that then find no server. */
  startError: null as Error | null
}
