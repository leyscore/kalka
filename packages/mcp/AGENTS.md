# MCP server

stdio and Hono HTTP MCP server that reuses Core tools (`packages/core/AGENTS.md`, Tools).

- MCP-only filesystem and server tools live in `packages/mcp/src/tool/registration.ts`; listener and session lifecycle under `packages/mcp/src/server/`, stdio under `packages/mcp/src/stdio/`, transport discovery under `packages/mcp/src/transport/`.
- Registration uses Standard Schema with Valibot JSON Schema conversion from the Core tool input contract; per-tool exposure comes from `isToolExposed()`.
- File access must resolve symlinks inside the effective MCP root. CLI defaults are the current directory on macOS and Linux and the home directory on Windows.
- Every HTTP request and WebSocket handshake passes `packages/mcp/src/server/guard.ts` first: an `Origin` must be on the allowlist and `Host` must be a loopback name, so web pages cannot drive the server (`tests/engine/mcp/server/guard.test.ts`).
- The stdio bridge must keep answering while the app is closed: tools list from the bundled definitions and calls return `APP_NOT_RUNNING_MESSAGE` from `packages/mcp/src/app-status.ts` (`tests/engine/mcp/stdio/app-closed.test.ts`).
- Core tool results become MCP content only in `packages/mcp/src/tool/response.ts`: the tool's own blocks stay unchanged and the app's `target` follows them as a text block and `_meta['kalka/document']`; file results (`ToolDef.output: 'file'`) get links from `packages/mcp/src/server/assets.ts`, which the server adds to `/rpc` and session calls alike (`tests/engine/mcp/server/responses.test.ts`).
- Tools ask the client's user (elicitation) or model (sampling) only through `packages/mcp/src/tool/interaction/`, when `clientCan()` confirms the declared capability and a transport that carries server requests, and keep their previous behavior otherwise. They return `inputRequired(...)` so the SDK serves every protocol revision, and change nothing before asking because the call runs again with the answer (`tests/engine/mcp/server/interaction.test.ts`).
- Keep browser lifecycle out of this package and out of Core.
- Transport tests live under `tests/engine/mcp/{server,stdio,transport}` with shared fixtures under `tests/helpers/mcp`. Tests never reach the real profile's socket or discovery file: the `bun test` preload moves both defaults to a temporary directory, and every test server takes `testSocketPath()` and `httpPort: 0` (`tests/engine/mcp/test-support/discovery-isolation.test.ts`). Playwright starts the development MCP companion through the Vite automation plugin; see `tests/AGENTS.md`.
