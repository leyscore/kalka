# Kalka MCP server

MCP server for [Kalka](https://kalka.design), an open source design app where every layer is real HTML and CSS. It lets Claude Code, Cursor, Codex and other MCP clients read, create and edit designs on the same canvas you work on.

The server talks to the Kalka desktop app, so [install Kalka](https://kalka.design/download) and keep it open.

## Use it

```json
{
  "mcpServers": {
    "kalka": { "command": "npx", "args": ["-y", "@kalka-design/mcp"] }
  }
}
```

Set `KALKA_MCP_ROOT` to limit the folder whose files Kalka may open and save for the agent.

Kalka can also set up most clients for you in Settings, MCP. To connect ChatGPT, Claude or any remote MCP client through Kalka Cloud, turn on Remote agents in the desktop app and add the address it shows (`https://app.kalka.design/w/<workspace>/mcp`).

Documentation: https://kalka.design/docs/mcp

## License

MIT
