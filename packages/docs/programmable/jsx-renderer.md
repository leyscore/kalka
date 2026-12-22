---
title: Design JSX
description: Write layers as JSX, and read a design back as JSX.
---

# Design JSX

Design JSX looks like React and makes layers instead of HTML. One call can draw a whole card, with its layout:

```jsx
<Frame name="Invoice" flex="col" gap={8} p={16} w={280} bg="#FFFFFF" rounded={12}>
  <Text size={16} weight={600}>
    Invoice sent
  </Text>
  <Text size={13} color="#6B7280">
    You will hear from us on Monday.
  </Text>
</Frame>
```

The [reference](../reference/design-authoring) has every element and attribute, with examples. It is the text agents get, so what it says is what the renderer takes.

## Where it runs

- **Agents** send it with the `render` tool.
- **Your code** builds it with `Frame`, `Text` and the other exports of `@kalka/design-jsx`, then draws it with `renderTree` or `renderJSX` from `@kalka/core/design-jsx`, which also handles icons, SVG and layout. For `.tsx` files, set `"jsx": "react-jsx"` and `"jsxImportSource": "@kalka/design-jsx"` in `tsconfig.json`.

A function that returns JSX repeats layers; it does not make a Kalka component. Use the component elements for something people will reuse in the editor.

## From a design to JSX {#exporting-to-jsx}

```sh
kalka export landing.fig -f jsx            # what render takes
kalka export landing.fig -f tailwind-jsx   # React with Tailwind classes
```

The first form can be changed and drawn again. It holds layout, paints, strokes, effects, masks, constraints and variable bindings. It does not hold text with several styles, vector outlines, layout grids, shared styles or component properties, and an instance comes out as a frame with its content.

Because a design reads as text, changes to it do too: see [comparing designs](./cli/comparing). To know what a change looks like, compare the pictures as well.
