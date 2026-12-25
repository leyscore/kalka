---
title: Vue SDK
description: Make an editor of your own from the parts the Kalka app is made of.
---

# Vue SDK

The Kalka app is a Vue shell around two packages. `@kalka/core` holds the editor: the document, the
undo history and every edit. `@kalka/vue` puts it on screen, as components that have behavior and no
looks and composables that keep up with the document. Use them to put a canvas in another product, or
to build an editor for one kind of work.

These packages are not on npm yet: use them from a clone of the [repository](https://github.com/leyscore/kalka), after `bun install` and `bun run build:packages`.

Vue is a peer dependency. So is `canvaskit-wasm`, which is optional: only operations on paths and
rasters need it.

## A small editor

This one has tools, pages, layers, a canvas, and fields for the position and size of a layer. It is
`packages/vue/example`, which `bunx vite packages/vue/example` runs from a clone of the repository
after `bun run build:packages`.

<<< ../../../vue/example/src/App.vue{vue}

Four things in it matter in any editor:

- **The state is reactive.** The core knows nothing of Vue, so `createEditor` is given
  `reactive(createDefaultEditorState(…))`. With a plain object nothing on screen would follow an
  edit.
- **One call provides the editor.** `provideEditor` goes in the shell, and every composable and
  every `Root` that works on the document looks for it above itself. `useEditor` throws where there
  is none.
- **The canvas is an element.** `useDomScene` fills it with the current page, each artboard an
  iframe that the browser lays out and paints. The element needs a position and a size, and hides
  what overflows.
- **Slots give values and `actions`.** What a component knows comes as slot props, what it can do is
  under `actions`, and an event tells the shell after the document has changed.

`getViewportSize` is worth passing to `createEditor` once the shell can zoom: it returns the size of
the canvas element, by which the editor fits a page or centers a layer. To select and drag on the
canvas, put a `canvas` element over the scene for `useCanvasInput`, and draw the selection with
`useSVGOverlay`.

## Panels

There is a composable for each part of a properties panel: `usePosition`, `useLayout`,
`useTypography` and so on. They read all the selected layers at once. Where the layers disagree, the
value is `MIXED`, a symbol, so a field can say so instead of showing the first one.

An edit has two halves. `updateProp` shows a value while a field is being dragged, and `commitProp`
makes one undo step of the whole drag, given the value it started from. A field that is only typed
in can call the first alone.

Lists of fills, strokes and effects come from `useEditorPropertyList`, whose items and actions fit
the props and events of `PropertyListRoot`. That component does not know the editor and works on any
list you give it.

## Fields that follow a variable

`BindableValueRoot` goes around a field whose value a variable may set. It finds its variables
through a provider: `useNumberBindingProvider` and `useColorBindingProvider` use those of the
document, and an object with the shape of `BindingProvider` can bring tokens from anywhere else.

Opening or focusing a bound field changes nothing. Its `policy` applies from the first new value:

| Policy                | What an edit does                                                                    |
| --------------------- | ------------------------------------------------------------------------------------ |
| `detach-on-edit`      | The layer keeps the new value and stops following the variable. This is the default. |
| `edit-variable`       | The variable itself changes, in the mode of the layer.                               |
| `readonly-when-bound` | Nothing, until the binding is removed.                                               |

## Where icons come from

The editor, its icon picker and its AI tools ask an `IconProvider` for icons, which is Iconify unless
`createEditor` is given another as `icons`. `@kalka/core/icons` has the type.

## Reference

- [Components](./components): props, events and slots.
- [Composables and functions](./composables): what each takes and returns.

Both are read from the sources of the package when this site is built.
