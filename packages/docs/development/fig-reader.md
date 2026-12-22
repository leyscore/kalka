---
title: Reading .fig files
description: How Kalka opens Figma files, and where the details are.
---

# Reading `.fig` files

Kalka opens a `.fig` without Figma, and saves it as a file Figma opens. The app, the CLI, the MCP
server and pasting from Figma all use the same reader, `@kalka/fig`.

```mermaid
flowchart LR
  File[.fig file] -->|headers| Pages[List of pages]
  Pages -->|page asked for| Records[Its records and their components]
  Records --> Instances[What each instance shows]
  Instances --> Layers[Layers you can edit]
  Layers -->|only what changed| File
```

A few choices explain most of the code:

- **Pages come one at a time.** Opening lists them and reads the one on screen.
- **Instances are worked out, not copied.** The file only has what an instance changes. Kalka
  keeps that a value was set, even one equal to the component's, so a later edit of the component
  leaves it alone.
- **Saving touches little.** What you did not edit is copied from the file as it was.
- **Figma decides.** When its files leave a doubt, we try the case in Figma.

## Limits

A document can hold things Figma cannot show, such as breakpoints. They are kept in the file for
Kalka, and the export says so. Small differences of layout are possible in a text that Figma
measures again on opening. [Figma compatibility](../reference/figma-compatibility) lists what is
supported.

## Going further

The details are next to the code, in
[`packages/fig/docs`](https://github.com/leyscore/kalka/tree/main/packages/fig/docs): reading,
instances, open documents, saving, what we measured in Figma, and how to compare with it. See
also [the architecture of Kalka](./architecture) and [how it is tested](./testing).
