---
title: Scripting
description: Read and change a design with JavaScript, using the Plugin API that Figma scripts are written for.
---

# Scripting

`kalka eval` runs JavaScript on a design. Scripts get the `figma` object of Figma's Plugin API, so what you know from there works here, plus a `kalka` object for what Kalka adds.

```sh
kalka eval landing.fig -c 'figma.currentPage.findAll((n) => n.type === "TEXT").length'
```

The last expression is the result, printed as JSON when the output goes to another program or with `--json`. `return` and `await` work at the top level. `-q` prints nothing.

## Changing a file {#modify-and-save}

A script works on a copy in memory. `-w` saves over the file, `-o` elsewhere:

```sh
kalka eval landing.fig -w -c '
  for (const text of figma.currentPage.findAllWithCriteria({ types: ["TEXT"] })) {
    if (text.fontSize < 12) text.fontSize = 12
  }
'
```

Longer scripts are easier in a file of their own:

```sh
kalka eval landing.fig --stdin -o fixed.fig < fix-text.js
```

Give the command a file. Without one, it asks the open app to run the script, and the installed desktop app refuses: its security policy forbids running code from text. Only the app started from a checkout in development runs it, on the open document, where you can undo it. To change a document open in the installed app, call its tools with [`kalka tool call`](./app-control#calling-tools).

## What scripts can use {#supported-api-surface}

[Figma's Plugin API reference](https://www.figma.com/plugin-docs/) applies: layers and the tree, auto layout and grids, text and its ranges, paints and effects, components, variants, properties and slots, instances and overrides, variables and modes, local styles, prototype reactions, annotations, dev resources, plugin data. A few things differ:

- **Everything is loaded.** All pages are there from the start and fonts load by themselves. `loadAllPagesAsync`, `loadFontAsync` and `setCurrentPageAsync` exist, and return at once.
- **Lengths read as pixels.** `lineHeight` and `letterSpacing` accept Figma's `{ unit, value }` and give back pixels.
- **Setting a field wins over CSS.** A layer can carry CSS that has no field, such as `width: 50%`. Assigning `width` replaces it. `getCSSAsync()` returns everything the layer is drawn with.
- **Instances follow their component.** Moving or rotating a layer inside an instance is refused with Figma's error, except in a slot's content.
- **`figma.notify`** prints a warning, since there may be no window.

Some shortcuts take IDs, for scripts that work with the output of other commands: `figma.createVariable(name, type, collectionId, value)`, `figma.setVariableValue(id, modeId, value)`, `figma.bindVariable(layerId, field, variableId)` and `figma.createComponentFromNode(layer)`.

What only makes sense in Figma is missing: plugin windows, team libraries, FigJam and Slides, and `exportAsync`, for which there is [`kalka export`](./exporting). Reaching for a missing member of `figma` throws an error that names it and says why. `UNSUPPORTED_PLUGIN_API` in `@kalka/core/figma-api` has the whole list.

## Working controls {#the-kalka-api}

A component can [behave as a real control](/development/behaviours-and-preview), a switch or a slider for instance. `kalka.setBehaviour` binds it to the component's own properties and slots, by name:

```sh
kalka eval controls.fig -w -c '
  const set = figma.currentPage.findOne((n) => n.type === "COMPONENT_SET" && n.name === "Switch")
  const control = kalka.setBehaviour(set, "switch")
  control.bindValue("value", "State")
  control.bindPart("thumb", set.findOne((n) => n.name === "Thumb"))
  control.missing
'
```

`missing` lists what the control still needs, so the empty list means it works. `bindPart` takes a slot's name, or a frame to turn into a slot. `setNumber(value, { min, max, step, default })` sets a range, `states` names the property that holds hover, focus and the like, and `remove()` ends it.

`setBehaviour` also takes the whole description at once, as `{ kind, parts, numbers }`. `kalka.getBehaviour(layer)` reads one back, `kalka.behaviourKinds` lists the kinds with what each binds, and `kalka.createSlot(frame)` makes a slot. A name the component does not have fails with the names it has.

## Fonts in the document

A design can carry its fonts, with their licences, so that it looks the same offline and on every computer. They come from [Fontsource](https://fontsource.org), which has Google Fonts and other open families:

```js
const [family] = await kalka.searchFonts('fraunces', { limit: 5 })
await kalka.addFont(family.family)
kalka.fonts // what the document carries now
```

`kalka.removeFont(family)` takes one out.

## Strokes drawn by hand

A stroke can swell along its path and be drawn with a brush. `kalka.setStrokeDraw(layer, { widthProfile, brush })` takes the name of a preset, such as `'taper'`, or points of your own, and a brush such as `'SCATTER:stars'`. `null` removes either one, and leaving one out keeps it. `kalka.strokeDrawCatalog` has the names, and `kalka.getStrokeDraw(layer)` reads both back.
