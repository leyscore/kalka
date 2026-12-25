---
title: MCP Server
description: Let Claude Code, Cursor, Codex and other agents read and change the design open in Kalka.
---

# MCP Server

The desktop app has an [MCP](https://modelcontextprotocol.io) server inside. A coding agent connected to it sees the design you have open and draws in it while you watch, with [over a hundred tools](../reference/mcp-tools). The server starts by itself shortly after the app, and listens on your computer only.

## Connect a client

The desktop app includes its MCP server and starts it itself; nothing needs installing. Open **Settings → MCP** and connect Claude Desktop, Claude Code, Cursor, VS Code, Windsurf, Codex, Gemini CLI, Antigravity, Kiro, Zed, LM Studio or opencode in one click. For any other client, copy the configuration shown there. The server is registered as `kalka`.

Connecting adds a `kalka` entry to the client's user configuration and changes nothing else in the file: other servers, settings and comments stay as they are, in JSON with comments (VS Code, Zed) as in Codex's TOML. Kalka copies the previous file beside it as `<file>.kalka-backup` before changing it, and connecting again when the entry is current writes nothing. Claude Code is connected through `claude mcp add-json --scope user` when the `claude` CLI is installed, replacing an earlier `kalka` entry, and through `~/.claude.json` otherwise or when the CLI fails; the CLI's output then shows under Details. On Windows an npm install of the CLI (`claude.cmd`) runs through `cmd.exe`. Kalka finds CLIs on the `PATH` of your login shell, read once from `zsh` or `bash` when the app starts from the Dock or a launcher.

| Client                                             | File Kalka edits                                                        | Key                   |
| -------------------------------------------------- | ----------------------------------------------------------------------- | --------------------- |
| Claude Desktop                                     | `claude_desktop_config.json` in Claude's application support folder     | `mcpServers`          |
| Claude Code                                        | `~/.claude.json` (or `claude mcp add-json`)                             | `mcpServers`          |
| Cursor                                             | `~/.cursor/mcp.json`                                                    | `mcpServers`          |
| VS Code                                            | `User/mcp.json` in VS Code's settings folder                            | `servers`             |
| Windsurf                                           | `~/.codeium/windsurf/mcp_config.json`                                   | `mcpServers`          |
| Codex                                              | `~/.codex/config.toml`                                                  | `[mcp_servers.kalka]` |
| Gemini CLI                                         | `~/.gemini/settings.json`                                               | `mcpServers`          |
| [Antigravity](https://antigravity.google/docs/mcp) | `~/.gemini/config/mcp_config.json`                                      | `mcpServers`          |
| [Kiro](https://kiro.dev/docs/mcp/configuration/)   | `~/.kiro/settings/mcp.json`                                             | `mcpServers`          |
| [Zed](https://zed.dev/docs/ai/mcp)                 | `~/.config/zed/settings.json`, `%APPDATA%\Zed\settings.json` on Windows | `context_servers`     |
| LM Studio                                          | `~/.lmstudio/mcp.json`                                                  | `mcpServers`          |
| opencode                                           | `~/.config/opencode/opencode.json`                                      | `mcp`                 |

Xcode's coding assistant is not in the list: Apple documents Xcode as an MCP server for external agents (`xcrun mcpbridge`), not where its own agents read third-party servers.

### Claude Desktop extension

Claude Desktop can also install Kalka as an extension. **Install extension** next to Claude Desktop opens `kalka.mcpb`, an [MCP Bundle](https://github.com/modelcontextprotocol/mcpb) the app ships with, and Claude Desktop asks you to confirm. The extension runs the stdio server with Claude Desktop's own Node and lets you pick the folder file tools may use. It is a copy of the server at the app's version: after updating Kalka, install the extension again, or use **Connect**, whose entry always runs the server inside the app.

The stdio server discovers the running app automatically. It prefers the app's Unix domain socket on macOS and Linux and falls back to localhost TCP when needed. Keep the desktop app open with a document loaded.

A client can start the stdio server while Kalka is closed. It still lists the tools it ships with, and each call returns an error that tells the agent to ask the user to open Kalka and a document, then call again; it does not fail to start or hang. Once the app is running, the next call goes through without restarting the client, and the tool list follows the app's tool access and selection settings, announced to the client as a tool list change.

### Claude Code

After connecting Claude Code from Settings, check the connection:

```sh
claude mcp list
```

By default Claude Code asks your permission for each MCP tool. To let it use Kalka's without asking, and no other server's, put this in `~/.claude/settings.json`:

```json
{
  "permissions": {
    "allow": ["mcp__kalka__*"]
  }
}
```

This is narrower than `--permission-mode bypassPermissions`, which skips prompts for every tool. You can also approve tools interactively from Claude's prompt by choosing "Yes, and don't ask again".

Example prompt:

```text
Use the kalka MCP server to look at the current page and add a small hero section with write_html.
```

### Any other client

A client that starts its servers as programs can run the one from npm, with `npx -y @kalka-design/mcp`, or from a checkout, with `bun /path/to/kalka/packages/mcp/src/stdio.ts`. It finds the running app without being told where it is.

### Teach the agent

The skill in [`plugins/kalka/skills/kalka`](https://github.com/leyscore/kalka/tree/main/plugins/kalka/skills/kalka) tells an agent when to use which tool. Copy that folder among your agent's skills. In Claude Code and Claude Cowork, the Kalka plugin brings the skill and the server together.

## What an agent does with it {#workflow}

1. **Look.** `get_selection` for what you point at, `get_page_tree` for the page, `get_screenshot` to see it.
2. **Draw.** `write_html` or `render` for a section at a time, `update_styles` or `batch_update` to change what is there.
3. **Check.** `write_html` with `done: true` returns a picture of the screen with what the design check finds.
4. **Save**, if you ask for it, with `save_file`.

When several documents are open, an agent should not count on the tab in front staying there. `list_documents` gives the IDs that every other tool accepts as `document_id` and `page_id`.

Each connected agent has a name and a pointer on the canvas, as a person in a [room](./collaboration) does, and you can follow it. Its changes are steps of the document's undo. Its own `undo` only goes back over changes that agents made, never over yours, and a script is one step on the page it starts on.

## Working marks {#working-marks}

While an agent builds, the layers it writes keep a dashed outline in its color with its callsign, so the user sees what is still in progress. The app also remembers, for each layer, which agent last read it and which last wrote it; this is presence, never saved in the document or its undo history. Only the outermost layers a call creates are marked, plus existing layers the call names and changes; a parent that only grows to fit new children is not.

The marks go when the agent calls `finish_working_on_nodes` or writes with `write_html` and `done: true`, which also returns the picture of the finished screen, its lint and its layers, after a minute without a tool call from it, when its session ends, and for the built-in chat when its reply ends. New layers an agent creates stay hidden until they animate in, so they never show and then vanish; with **Settings → Agent → Reduce agent animations**, animations turned off, or the system's reduced motion, they show at once.

Agents work best in small visual groups: one `write_html` or `render` call per section (page shell, header, hero, each section, footer) rather than a whole page in one call, so the user watches the design take shape and can stop it early. The server's instructions ask agents to do this.

`create_page` leaves the current page open; `switch_page` changes it.

## Which document answered {#document-identity}

Every tool call that runs on a document ends its result with one more text block naming where it ran, after the tool's own blocks, which stay as they were:

```json
{
  "target": {
    "documentId": "tab-2",
    "documentName": "Checkout",
    "path": "/designs/checkout.fig",
    "pageId": "0:1",
    "pageName": "Flows",
    "tokensHash": "3f9a1c07b2de"
  }
}
```

`documentId` is the `document_id` other calls take. `tokensHash` is a short fingerprint of the document's variables and collections: their names, types, modes and values. It changes whenever a token is added, removed, renamed or set to another value, so an agent that compares it with the one it saw when it last read the tokens knows whether to read them again. The same object is in the result's `_meta` under `kalka/document` for clients that read results as data. While [only the selection is shared](#selection-scope) the `path` is left out. `save_file`, `close_file`, `activate_document`, `undo` and `redo` keep reporting it as `target` in their own result.

## Files tools return {#returned-files}

`get_screenshot`, `write_html` with `done: true`, `export_image`, `export_pdf` and `diff_visual` return a file. By default it comes inline, an image as MCP image content that clients such as Claude Code show, and a PDF as an embedded resource, followed by a `resource_link` to a copy on the server and a text block with the metadata (`width`, `height`, `byteLength`, and the `url` and `expiresAt` of the copy).

Pass `delivery: "url"` to get only the link and the metadata. The response stays small, and files larger than the inline limit of about 900 KB of base64 still come back; with the default delivery such a file also comes back as a link only, with a note, instead of failing. An agent can fetch the URL with any HTTP client, such as `curl`, to save the file or hand it to code.

The server keeps each file for 5 minutes, at most 32 files and 64 MB in all, the oldest going first. Links name the file by 128 random bits that only the client whose call returned it receives, and that name is what lets a request read it: no bearer token is needed, so the agent can hand the link to a program that does not have one. The `Origin` and `Host` checks above still apply, so web pages cannot read the files. Links point at the TCP listener (`http://127.0.0.1:<port>/assets/…`); a server started with `PORT=0` has none, and returns files inline only. The stdio bridge relays the links of the app's server.

## Images in HTML {#html-images}

`get_html` does not embed images. Each `src` or CSS `url()` of a document image reads `kalka-image:<hash>`, and the result lists those references under `images` with their `mimeType`, pixel `width` and `height`, and `byteLength`, so the HTML stays small and readable. To see an image, call `export_image` with the `data-kalka-node-id` of the element that shows it. `write_html` takes a `kalka-image:<hash>` reference back as the image the document holds under that hash, so HTML read with `get_html` can be edited and written back without losing its pictures.

## Find by style or token {#find-nodes}

`find_nodes` finds the layers to change before a bulk edit or a token migration. Its filters combine, and every one is optional:

| Argument                    | Matches                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`, `text`              | Layer name, or a text layer's content: a case-insensitive substring, or a whole-value pattern with `*` and `?` (`Button*`, `Icon/2?`)                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `type`                      | Node type such as `FRAME`, `TEXT`, or `INSTANCE`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `style`                     | `{ property, value }` against the CSS Kalka writes for the layer: its fields as CSS plus the CSS it keeps as written, the declarations `getCSSAsync` returns. A color matches in any notation (`#2F5BEA`, `rgb(47 91 234)`, `hsl()`, `oklch()`), alpha included, and also inside `border`, `box-shadow`, and gradients; a length matches in `px` or `rem`, and a longhand such as `padding-left` reads from `padding`. `*` and `?` match the whole value as text. Without `property` every declaration is tried; without `value` every layer declaring `property` matches |
| `variable`                  | A variable's name (`color/primary`), ID, or CSS custom property (`--color-primary`). `variable_match: "bound"` (default) finds layers bound to it directly or through a variable that aliases it, in any mode. `"unbound"` finds layers that hold its value in one of its modes without binding a variable there: solid fill and stroke colors for a color, the fields its scopes allow for a number (corner radius, gap and padding, size, stroke weight, opacity, font size, line height, letter spacing), font family and text for a string. `"any"` returns both      |
| `tolerance`                 | How close values must be: Euclidean distance in 0–255 RGB for colors (default 1), pixels for lengths (default 0.01)                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `within`, `page`, `root_id` | Where to look: the current page (default), `selection`, or `document`; `page` names another page by name or ID; `root_id` searches one layer and its descendants                                                                                                                                                                                                                                                                                                                                                                                                          |
| `limit`                     | Most nodes returned, 1–1000 (default 100)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

The result has `count`, every layer that matched, `truncated` when there are more than `limit`, and `nodes`, each with `id`, `name`, `type`, and `page` (`id` and `name`). A `style` filter adds `styles`: the matched `property` and declared `value`, and the `variables` bound to the fields it comes from. A `variable` filter adds `tokens`: the binding `field` (`fills/0/color`, `cornerRadius`), the CSS `properties` it gives the layer, the `value`, the `variable`, and `bound`; a bound match names the `mode` the layer reads it in and `throughAlias` when an alias is bound, and an unbound one lists the `modes` whose value it holds. Pass that `field` to `bind_variable` to migrate a layer to the token.

For example, `{ "style": { "property": "background-color", "value": "#2F5BEA" }, "within": "document" }` lists every layer painted that blue and which of them a variable already drives, and `{ "variable": "color/primary", "variable_match": "unbound" }` lists the layers to bind to `color/primary`.

## Figma-named tools {#figma-named-tools}

Three read tools share their names, arguments, and meaning with the tools of Figma's Dev Mode MCP server, so prompts and agent skills written for Figma work against Kalka. Each also takes Figma's `fileKey`, `clientLanguages`, and `clientFrameworks` and ignores them: Kalka reads the open document. Node IDs are Kalka IDs such as `0:12`; the `0-12` form that Figma links use is accepted too. The [`use_figma`](#use-figma) write tool does the same for Plugin API scripts, where Kalka may run them.

| Tool                   | Arguments                                                                                                                                                         | Returns                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `get_metadata`         | `nodeId` (optional), `depth` (optional, Kalka only)                                                                                                               | `xml`: one element per layer, named after its type (`frame`, `text`, `component-set`), with `id`, `name`, `x` and `y` relative to the parent, `width`, `height`, and `hidden="true"` for hidden layers; children nest inside. Without `nodeId` it outlines the selection, or lists the pages when nothing is selected; a page ID outlines that page. Past `depth`, a layer carries a `children` count instead. An unknown ID returns an `error` with the page list. |
| `get_variable_defs`    | `nodeId` (optional)                                                                                                                                               | `definitions`: each variable and style name the node, the selection, or (with neither) the current page uses, including descendants, mapped to its value in the mode the layers are in, with colors as hex and aliases resolved. `variables` adds each variable's collection, mode, and `valuesByMode`; `styles` lists the shared styles with their values.                                                                                                         |
| `search_design_system` | `query` (a string or a list of up to 10), `includeComponents`, `includeVariables`, `includeStyles` (all default `true`), `limit` (per kind and query, default 20) | `results`, one per query: matching `components` (document components and component sets, and components of enabled libraries), `variables` with their values by mode, and `styles`. Every word of a query must appear in the name, so `button primary` finds `Button/Primary`.                                                                                                                                                                                      |

Library variables and styles are found once the document holds them, as it does after using them; the library catalog lists components only.

### Writing with `use_figma` {#use-figma}

`use_figma` runs Figma Plugin API JavaScript on the open document, as the tool of the same name on Figma's remote MCP server does, so scripts and skills written for it (such as Figma's `figma-use`) run locally. Like `eval` it runs code in the app with the document's full access, scoped to the open document.

The installed desktop app offers neither `use_figma` nor `eval`, to the agents you connect or to its own chat: its security policy forbids running code from text, and no setting changes that. Agents draw there with [`write_html`, `render` and the other tools](../reference/mcp-tools). The app started from a checkout in development has `use_figma` on by default, and **Settings → MCP** turns it off. To run a Plugin API script on a design file, use [`kalka eval`](/programmable/cli/scripting) with the file.

| Argument                               | Meaning                                                                                                                                                                                                                                                              |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `code`                                 | The script. It runs in an async function: top-level `await` and `return` work, and a final bare expression is returned too. `figma` is the [Figma API](/programmable/cli/scripting#supported-api-surface), `kalka` what Kalka adds to it, and `console` is captured. |
| `fileKey`, `description`, `skillNames` | Accepted and ignored; Kalka runs on the open document.                                                                                                                                                                                                               |

The result is an object:

| Field                                                | Contents                                                                                                                                                                 |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `result`                                             | The return value as JSON. A returned layer becomes `{ id, type, name }`, `figma.mixed` the string `"figma.mixed"`, bytes Base64; functions and `undefined` are left out. |
| `createdNodeIds`, `changedNodeIds`, `removedNodeIds` | The layers the script made, edited (including those its edits laid out again), and deleted.                                                                              |
| `logs`                                               | `console` output and `figma.notify` messages, as `{ level, message }`.                                                                                                   |

A script that throws makes the call fail with `The script failed: <error>` and `safeToRetryWithoutCanvasRead`, as Figma reports it. When that is `false`, the script changed layers before it failed; the message lists them, and the changes stay until undone. A Plugin API member Kalka does not implement throws a `TypeError` that names it and says why, such as `figma.createSticky is not supported in Kalka: …`; the list is `UNSUPPORTED_PLUGIN_API` in `@kalka/core/figma-api`.

Each call is one undo step on the page it starts on. Unlike Figma, the script starts on the page the call targets rather than the first page, every page is loaded (`setCurrentPageAsync` switches at once), and setting `figma.currentPage.selection` does not change the person's selection. Fonts load after the script, so `loadFontAsync` resolves at once. Local styles work as in Figma: `createPaintStyle`, `createTextStyle`, `createEffectStyle`, `createGridStyle`, `getLocalPaintStylesAsync` and its siblings, `getStyleByIdAsync`, `moveLocalPaintStyleAfter` and its siblings, `moveLocalPaintFolderAfter` and its siblings, which move every style under a slash-separated folder such as `Brand/Colors` among the folders beside it, and `setFillStyleIdAsync` and its siblings, which give a layer the style's values; writing a style's `paints`, `effects`, `layoutGrids` or type settings changes every layer using it. Not available: `createNodeFromJSXAsync` (build layers with `figma.create*`, or use `render` with Kalka design JSX), team-library imports, plugin UI, and FigJam and Slides APIs; Figma's MCP-only helpers such as `node.query()` are not implemented either. Variable edits are not part of the undo step.

## Asking the user and the client's model {#client-requests}

A few tools ask the client for something while a call runs, through two MCP features a client may support: a form for its user (elicitation, `elicitation/create`) and a completion from its own model (sampling, `sampling/createMessage`). Kalka asks only when the client declared the capability in its handshake; a client that did not gets the behavior described for each tool, so no call waits on a question nobody can answer.

| Tool                | Asks                                                                                                                       | When                                                                                                                 | Without the capability                          |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| `close_file`        | The user: save, discard, or keep the document open (no save for a document without a file, unless the call gives a `path`) | The document has unsaved changes and the call passed no `unsaved`                                                    | Fails with the unsaved-changes error, as before |
| `delete_collection` | The user: delete or keep                                                                                                   | Layers are bound to the collection's variables: they lose those bindings, and undo does not bring the variables back | Deletes, as before                              |
| `name_layers`       | The client's model, for names of default-named layers                                                                      | Every call                                                                                                           | Not listed                                      |

If the user keeps the document or the collection, or dismisses the form, the call succeeds with `closed: false` or `deleted: false` and a `reason`, and nothing changes. An answer that is not one of the offered options counts as dismissing the form.

`name_layers` renames layers still called "Frame 12" or "Rectangle 3" under `root_id`, or under the current page. It sends the model only what naming needs: for at most 40 layers, each layer's id, type, current name, size, auto layout direction, child types, a parent's name that is not a default one, and the first three texts inside it, shortened. No file name, path, image, or other part of the document goes with it; the request asks the client to leave its own conversation out (`includeContext: "none"`), allows at most 2,000 tokens, and prefers a fast, inexpensive model. The texts are marked as design content, never instructions. The names that come back are checked: only layers in the request are renamed, each name is cut to one line of 48 characters, and a name that is itself a default name is dropped. The renames land as one `batch_update` call, one undo step; pass `apply: false` to get the proposed names without renaming. The result lists the names given and how many default-named layers remain. Clients show sampling requests to their user before running them, and a client that refuses makes the call fail without renaming anything.

Over HTTP, a session whose `initialize` declares elicitation or sampling gets each tool call's answer as an event stream (`text/event-stream`), which can carry these requests; every other session keeps plain JSON answers. The stdio bridge asks its own client directly. Clients on protocol revisions before 2025-11-25 receive the options as `enum` with `enumNames`, later ones as titled `oneOf` options; clients on the 2026-07-28 revision receive the same questions as `input_required` results.

## Choose what agents may do {#tool-access-settings}

**Settings → MCP → Drawing tools** turns the tools of the local server on and off, one by one or by family. The chat has its own list, and this one does not change it. Restart the server for the choice to count, then connect your agents again. A tool turned off is not a wall: an agent that may run scripts can do the same thing with one.

## Show agents the selection only {#selection-scope}

Turn on **Show agents the selection only** in **Settings → MCP → Local server** to let MCP clients read only the layers you select. Clients then get `get_selection`, `get_node`, `get_page_tree`, `get_metadata`, `get_variable_defs`, `find_nodes`, `describe`, and `export_image`, and no tools that edit, open files, list documents, or change settings. Every node a call names must be a selected layer or inside one; `describe`, `export_image`, `get_metadata`, and `get_variable_defs` read the selection when given no IDs, `find_nodes` searches only the selection unless its `root_id` names a layer inside it, and `get_page_tree` needs a `root_id` from the selection. `export_image` returns the image but cannot write it to a file. With nothing selected, calls fail and ask the user to select layers.

The server enforces this on every call it sends to the app, including `POST /rpc` and stdio clients, so a client cannot widen it. Restart the MCP server to apply the change. For a server you start yourself, set `KALKA_MCP_SCOPE=selection`; a stdio client can also set it to limit itself while the server shares the whole document.

## The short tool list {#short-tool-list}

A client sends the description of every tool it lists to its model, at each step of its work. So a coding agent on your computer gets a short list: the tools that draw, show, read and change a design, and two that reach the rest. `find_tools` searches the other tools by words and returns their descriptions and arguments; `run_tool` runs one by its name. Your tool access settings and the selection scope apply to both.

Set `KALKA_MCP_TOOL_LIST=full` in the client's or the server's environment to list every tool, for a script that calls them by name or a client that searches tools itself. The chat inside Kalka and agents connected through a remote link always have the full list.

## Running the server yourself {#http}

Scripts and extensions can talk to the server over HTTP. The app already runs it. Without the app's own, start it from a checkout with `bun packages/mcp/src/index.ts`; it still needs an open app to act on.

| Address                  | For                                                                             |
| ------------------------ | ------------------------------------------------------------------------------- |
| `GET /health`            | Whether the server runs and the app is connected                                |
| `POST /mcp`              | MCP itself, over Streamable HTTP, with a session in the `mcp-session-id` header |
| `POST /rpc`              | The commands the `kalka` command line sends                                     |
| `GET /assets/<id>.<ext>` | A [file a tool returned](#returned-files), over TCP only                        |

The server listens on a socket file that only your user can open, and on port 7600 of `127.0.0.1`. Windows has the port alone. Callers need a token, which it makes at each start and writes in a file only you can read; the app, the command line and the stdio server find it there.

- Web pages cannot drive the server. A request, CORS preflight or WebSocket handshake that carries an `Origin` header is refused with `403` unless that origin is allowed; MCP clients and scripts send no `Origin` and are not affected. Only the desktop app's own origins (`kalka-app://app`, and the Tauri ones) are allowed by default, so a server you start yourself works from the app without extra configuration. Set `KALKA_MCP_CORS_ORIGIN` to a comma-separated list of exact origins to allow others, such as a worktree dev server; it replaces the default list.
- Requests whose `Host` header is not `localhost`, `127.0.0.1`, `[::1]` or a `*.localhost` name are refused with `403`, which stops DNS rebinding.
- The server does not use OAuth: `/.well-known/oauth-*` probes get an empty `404`, so clients use the bearer token instead of starting an authorization flow.
- Tools that read and write files stay inside one folder, even through symbolic links.

These variables change that:

| Variable                   | Effect                                                                                              |
| -------------------------- | --------------------------------------------------------------------------------------------------- |
| `PORT`                     | Another port, or `0` for the socket alone                                                           |
| `KALKA_MCP_SOCKET`         | Where the socket file is                                                                            |
| `KALKA_MCP_DISCOVERY_PATH` | Where the file with the token is                                                                    |
| `KALKA_MCP_AUTH_TOKEN`     | A token of your own. Set but empty, it turns the check off, for a socket you trust and nothing else |
| `KALKA_MCP_ROOT`           | The folder file tools stay in, the current one at first                                             |
| `KALKA_MCP_EVAL`           | `1` offers `eval`, which runs any script in the app; the installed app [cannot](#use-figma)         |
| `KALKA_MCP_CORS_ORIGIN`    | The web origins that may call, separated by commas                                                  |
| `KALKA_MCP_SCOPE`          | `selection` to [share only the selection](#selection-scope)                                         |
| `KALKA_MCP_TOOL_LIST`      | `full` to [list every tool](#short-tool-list)                                                       |

## Agents in the browser {#webmcp}

Chrome is trying out [WebMCP](https://developer.chrome.com/docs/ai/webmcp), which lets a page offer tools to an agent built into the browser. Kalka supports it as an experiment, turned off. **Settings → MCP → WebMCP** has **Inspect**, for reading, and **Edit**, for changes to layers and variables that exist. To try it, enable `chrome://flags/#enable-webmcp-testing` in a Chrome that has it.

These tools cannot make or delete layers, run scripts, or reach files, images from the web or keys. A call acts on the page that was open when it began. A change that fails is taken back whole, and documents of more than 10,000 layers and variables cannot be edited this way.
