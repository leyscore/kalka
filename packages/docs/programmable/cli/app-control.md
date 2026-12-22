---
title: Controlling the App
description: Open, save, switch, and close documents, undo and redo, change settings, and call any editor tool in the running app from the CLI.
---

# Controlling the App

While the desktop app is running, the CLI drives it over the same automation bridge as the [MCP server](/programmable/mcp-server). Every command on this page except headless `tool call` needs the running app.

## Documents

Each open tab is a document with a stable ID. List them, then pass `--document-id` (and `--page-id`) to aim a command at a background tab without switching to it:

```sh
kalka documents list --json
kalka tree --document-id tab-123 --page-id 0:1
```

Open, create, save, and close documents:

```sh
kalka documents open designs/landing.fig      # opens in a new tab
kalka documents new --path designs/draft.fig  # empty document, saved to the path
kalka documents save --document-id tab-123
kalka documents save --document-id tab-123 --path designs/copy.fig
kalka documents close --document-id tab-123
kalka documents close --document-id tab-123 --save      # or --discard
```

Relative paths resolve against the shell's working directory. These commands never open a dialog in the app, because nobody may be there to answer it. Closing a document with unsaved changes fails unless you pass `--save` or `--discard`, and saving a document that has never been saved needs `--path`. Each command prints the document and page it acted on; with `--json` it prints `{ "result", "target" }`, so a script can read the new document's ID from `target.documentId`.

To bring a tab to the front, optionally on a specific page:

```sh
kalka documents activate tab-123 --page-id 0:4
```

## Undo and redo

Step back through changes made through the CLI and MCP, like **Edit → Undo** and **Edit → Redo**:

```sh
kalka undo --document-id tab-123
kalka redo --document-id tab-123 --json
```

```json
{
  "result": { "applied": true, "label": "Set opacity", "scope": "document" },
  "target": {
    "documentId": "tab-123",
    "documentName": "Landing",
    "pageId": "0:1",
    "pageName": "Page 1"
  }
}
```

When there is nothing to undo or redo, the command says so and `result.applied` is `false`.

The editor has one history, shared by you and every automation client, so **Edit → Undo** in the app steps back through any change, newest first. Automation is narrower: `undo` and `redo` only act on a step that the CLI or MCP made, and only while it is the newest one. If the newest change was made in the editor, the command fails and leaves it alone, so an agent can't revert your work. They also fail while the document is in vector edit mode, whose history belongs to the editing session.

Each CLI or MCP command that edits the document is one undo step. An `eval` script is recorded against its target page: if it switches `figma.currentPage` and edits another page, those edits are not part of the undo step.

## Settings

Read and change app settings by dotted key while the app is running. Changes apply at once in the open app, as if made in **Settings**:

```sh
kalka settings list
kalka settings get
kalka settings get appearance.theme
kalka settings set appearance.theme light
kalka settings set editing.snapping.pixelGrid false
kalka settings set chat.maxAgentSteps 100
kalka settings set chat.followAgents false
kalka settings set ai.thinkingLevel high
```

`settings list` prints every key you can change with its current value and the values it accepts; `--json` gives the same as an array of `{ key, value, type, values }`. Values are read as JSON when they parse (`false`, `100`, `"auto"`) and as plain strings otherwise. Invalid keys and values are rejected without changing anything.

| Key                                | Values                                                                                                                                                                  |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `appearance.theme`                 | `dark`, `light`, `auto`                                                                                                                                                 |
| `appearance.language`              | `en`, `de`, `es`, `fr`, `it`, `ja`, `pl`, `ru`, `zh-CN`                                                                                                                 |
| `appearance.animations`            | `system`, `off`                                                                                                                                                         |
| `appearance.reduceAgentAnimations` | `true`, `false` (agents' edits show at once instead of animating in)                                                                                                    |
| `editing.snapping.geometry`        | `true`, `false`                                                                                                                                                         |
| `editing.snapping.objects`         | `true`, `false`                                                                                                                                                         |
| `editing.snapping.pixelGrid`       | `true`, `false`                                                                                                                                                         |
| `rendering.canvasBackground`       | `kalka`, `document` (Kalka's canvas color or the page color the document saved)                                                                                         |
| `recovery.enabled`                 | `true`, `false`                                                                                                                                                         |
| `chat.reasoningDisplay`            | `collapsed`, `while-thinking`, `expanded`                                                                                                                               |
| `chat.maxAgentSteps`               | integer 1–1000                                                                                                                                                          |
| `chat.changePreviewSize`           | `off`, `small`, `medium`, `large`                                                                                                                                       |
| `chat.followAgents`                | `true`, `false` (the view follows agents while they work)                                                                                                               |
| `ai.designModel`                   | ID or name of a model profile that can design, from `settings list`; switches the model the AI chat uses                                                                |
| `ai.thinkingLevel`                 | `default`, `off`, `minimal`, `low`, `medium`, `high`, `xhigh`; sets the Design profile's level and the chat's next message (not for ACP agents, which choose their own) |
| `code.defaultSource`               | `design-jsx`, `tailwind-jsx`, `html-css` (what the Code panel shows first)                                                                                              |
| `designCheck.showOnCanvas`         | `true`, `false`                                                                                                                                                         |
| `designCheck.preset`               | `recommended`, `strict`, `accessibility`                                                                                                                                |
| `designCheck.disabledRules`        | JSON array of rule IDs, e.g. `["no-default-names"]`; see `kalka lint --list-rules`                                                                                      |

Credentials and API keys, model connections and base URLs, MCP connections, storage, and tool access are deliberately not available here: an automation client can't read secrets or grant itself access. `ai.designModel` only chooses among model profiles you already set up in **Settings → Models**.

## Calling tools

Every editor tool the MCP server exposes is also available from the CLI. List them, inspect a tool's arguments as JSON Schema, and call it with a JSON object:

```sh
kalka tool list
kalka tool describe set_fill
kalka tool call set_fill --args '{"id":"0:5","color":"#2563eb"}'
kalka tool call set_fill --document-id tab-123 --args-file fill.json
echo '{"name":"Icons"}' | kalka tool call create_page --args-file -
```

Pass a file to run a tool headlessly instead. Changes to a file are kept only with `--write` (back to the input) or `--output`:

```sh
kalka tool call create_page design.fig --args '{"name":"Icons"}' --write
kalka tool call get_page_tree design.fig --json
```

For multi-step edits, [`eval`](./scripting) runs a whole script against the same Figma-compatible API.
