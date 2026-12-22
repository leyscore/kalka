---
title: Controlling the App
description: Open and save documents, undo, change settings and call the editor's tools in the running app.
---

# Controlling the App

With the desktop app open, the command line can act on it. It talks to the same local server as [coding agents](../mcp-server), so both see the same documents and the same tools.

## Documents

```sh
kalka documents list
kalka documents open designs/landing.fig
kalka documents new --path designs/draft.fig
kalka documents save --path designs/copy.fig
kalka documents activate tab-123 --page-id 0:4
kalka documents close --discard              # or --save
```

Each tab has an ID that stays the same while it is open. Without `--document-id` a command takes the tab in front, which may not be the one you think: a script should read the ID from `kalka documents list --json`, or from `target.documentId` in the `--json` answer of `open` and `new`, and pass it to every command.

Nothing here opens a dialog in the app. Where the app would ask, the command fails and says what to add: `--save` or `--discard` to close a document with changes, `--path` to save one that has no file yet.

## Undo and redo

`kalka undo` and `kalka redo` step through what the command line and agents changed. They only ever take the newest change of the document, and only if it was made that way: when you changed something in the editor since, they refuse, so a script never takes back your work. In the app, **Undo** goes through everyone's changes. While a vector is being edited, the commands wait for you to leave it.

A command is one step, however many layers it changes. An `eval` script is one step on the page it started on; what it changes on other pages cannot be undone this way.

## Settings

```sh
kalka settings list                              # each setting, its value, what it accepts
kalka settings get appearance.theme
kalka settings set appearance.theme dark
kalka settings set chat.maxAgentSteps 100
```

The app follows at once. A key or a value that does not exist changes nothing and says so. `designCheck.disabledRules` takes a JSON list, such as `'["no-default-names"]'`, with names from `kalka lint landing.fig --list-rules`, and `ai.designModel` the name of a model you already set up.

Keys, connections and the tools agents may use are not in the list. They can only be changed in the app, so that no script or agent can read a secret or give itself more rights.

## Tools {#calling-tools}

Any [tool agents have](/reference/mcp-tools) can be called by hand:

```sh
kalka tool list
kalka tool describe set_fill
kalka tool call set_fill --args '{"id":"0:5","color":"#2563eb"}'
kalka tool call set_fill --args-file fill.json      # or - to read stdin
```

With a file, the tool works on it and the app is not needed. The file is only written with `--write` or `--output`:

```sh
kalka tool call create_page landing.fig --args '{"name":"Icons"}' --write
```

For more than a few calls, a [script](./scripting) is shorter.
