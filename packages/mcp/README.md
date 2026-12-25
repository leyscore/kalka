# Kalka MCP server

Model Context Protocol server for [Kalka](https://kalka.design). It lets MCP clients such as Claude Code, Cursor, and Windsurf inspect and edit designs through the running app, reusing the same tool definitions as the built-in AI chat. The server talks to the Kalka desktop app, so keep it open.

Add it to an MCP client:

```json
{
  "mcpServers": {
    "kalka": { "command": "npx", "args": ["-y", "@kalka-design/mcp"] }
  }
}
```

Or install it globally with `npm install -g @kalka-design/mcp` and run `kalka-mcp`, the stdio transport. In this repository the package also builds `kalka-mcp-http`, the Streamable HTTP transport the desktop app bundles for browser extensions and scripts.

On macOS and Linux, local clients prefer a private Unix domain socket; Windows and unavailable sockets fall back to localhost TCP. File access is limited to the effective MCP root (`KALKA_MCP_ROOT`).

- Setup and client configuration: https://github.com/leyscore/kalka/blob/main/packages/docs/programmable/mcp-server.md
- Source and issues: https://github.com/leyscore/kalka

MIT License.
