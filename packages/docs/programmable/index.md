---
layout: doc
title: Automation
description: The ways to work on Kalka designs without the mouse, from a terminal, an agent or your own code.
---

# Automation

A Kalka design is a file you own, and the editor is only one way to change it. The others all run the same engine, so a layer made by a script is laid out, bound to variables and undone like one you drew.

| You want to                                          | Use                                                                             |
| ---------------------------------------------------- | ------------------------------------------------------------------------------- |
| Ask for a design in words                            | The [chat](./ai-chat) in the app                                                |
| Let Claude Code, Codex, Cursor or another agent draw | The [MCP server](./mcp-server), or the agent [inside the chat](./coding-agents) |
| Read, check, compare or export files in a build      | The [command line](./cli/inspecting)                                            |
| Change many layers at once                           | A [script](./cli/scripting) with Figma's Plugin API                             |
| Write layers as components                           | [Design JSX](./jsx-renderer)                                                    |
| Draw with other people                               | [Rooms](./collaboration), without a server                                      |
| Point from a page to a layer                         | [Links](./links)                                                                |
| Build an editor of your own                          | The [Vue SDK](./sdk/) and the [JavaScript libraries](./native-api)              |

The command line works on files with the app closed, and on the open document when you give it none.
