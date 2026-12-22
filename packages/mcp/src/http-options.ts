const SESSION_HEADERS = ['mcp-session-id', 'mcp-protocol-version']

/** What a page of an allowed origin may send to the server, and read in its answers. */
export const CORS_RULES = {
  allowMethods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
  // `x-mcp-token` is Kalka's own, for clients that cannot set `Authorization`, as some IDE plugins.
  allowHeaders: [
    'Content-Type',
    'Authorization',
    'x-mcp-token',
    'Last-Event-ID',
    ...SESSION_HEADERS
  ],
  exposeHeaders: SESSION_HEADERS
}
