---
title: JavaScript Libraries
description: The packages Kalka is made of, and which one to import for what.
---

# JavaScript Libraries

The editor is built from packages you can import. Their type declarations have the exact signatures; this page says where to look.

| To                                                                 | Import                                                                              |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| Hold a document in memory: layers, variables, components, geometry | `SceneGraph` from `@kalka/scene-graph`, see [Scene Graph](../reference/scene-graph) |
| Edit it as the app does, with selection, events and undo           | `createEditor` from `@kalka/core/editor`                                            |
| Lay it out                                                         | `computeLayout` and `computeAllLayouts` from `@kalka/core/layout`                   |
| Draw from JSX                                                      | `@kalka/design-jsx` and `@kalka/core/design-jsx`, see [Design JSX](./jsx-renderer)  |
| Run Figma scripts                                                  | `@kalka/core/figma-api`, see [Scripting](./cli/scripting)                           |
| Offer the agents' tools                                            | `ALL_TOOLS` from `@kalka/core/tools`, see [MCP Tools](../reference/mcp-tools)       |
| Put an editor on a page                                            | `@kalka/vue`, see [Vue SDK](./sdk/)                                                 |

## Graph or editor

A change made on the graph is just that: nothing can undo it, instances are not brought up to date and nothing is laid out again. That suits a script that builds a file. In anything people edit, go through the editor's actions, which do all of it.

Scripts given to `kalka eval` see `figma` and `kalka`, not these packages.
