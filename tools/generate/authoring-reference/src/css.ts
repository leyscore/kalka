import { table } from '#authoring-reference/table'
import { capitalize } from 'es-toolkit'

import { BOX_PROPERTIES, type PropertyFamily, TEXT_PROPERTIES } from '@kalka/scene-graph/css-model'

const INTRODUCTION = `---
title: Layers and CSS
description: Which CSS properties carry which fields of a layer, when Kalka reads a page and when it writes one.
---

# Layers and CSS

A layer is a web element in the making. One table says how its fields and CSS stand for each other, and everything goes through it: the canvas, HTML and Tailwind export, HTML import, a page of a Kalka folder, and the styles an agent edits. A row below is a family of that table: the properties on the left carry the fields on the right, in both directions.

Some fields are listed because the CSS depends on them without holding them. A gradient's angle, for example, depends on the size of the box.`

const AROUND = `## What CSS cannot say with one property

- **Colors** are written as hex, or as \`rgba\` when they let something through. A field bound to a variable is written as \`var(--name)\` wherever that draws the same.
- **Noise, texture, glass, progressive blurs and image adjustments** have no CSS function. They become SVG filters inside a \`data:\` address, in \`filter\` or \`backdrop-filter\`.
- **Masks, patterns, hover and other states, breakpoints and animations** are not in the table. The code that writes the page adds them, in \`packages/dom-css/src/export\`.
- **Vectors and boolean groups** become an \`<svg>\`.
- **Declarations that no field holds** stay with the layer as written, and come back in the page.

## Tailwind

Tailwind classes come from this same CSS. A page kept as HTML has code of its own, so its Tailwind starts from that code instead: every element stays, its rules become utilities on the elements they match, and states, media queries and pseudo-elements become variants. Where Tailwind orders two utilities against the cascade of the page, the winning one takes \`!\`. What no utility can say (\`@keyframes\`, \`@font-face\`, \`::selection\`) stays in a leading \`<style>\`.

## Reading CSS

In the app, a browser reads the page: it lays the document out in an isolated frame, and Kalka takes the computed styles and boxes. That is the reference.

Where there is no browser, as in the command line and in tests, a smaller reader does the work. It knows ordinary selectors, the cascade, variables, the usual shorthands and \`calc()\` products as Tailwind writes them. It treats every media query as true, and it does not lay anything out. When a page matters, import it in the app.

An image given by a \`data:\` address becomes a fill of the document. One given by a web address keeps that address, for the page to be written back with it.`

const codes = (names: readonly string[]) =>
  names.length === 0 ? 'None: the parent decides' : names.map((name) => `\`${name}\``).join(', ')

const familyTable = (families: readonly PropertyFamily[]) =>
  table(
    ['What', 'CSS', 'Fields of the layer'],
    families.map(({ name, properties, fields }) => [
      capitalize(name),
      codes(properties),
      codes(fields)
    ])
  )

/** The page on how layers and CSS stand for each other, from the table that converts them. */
export function cssReference(): string {
  const boxes = `## Boxes\n\nFrames, components, shapes and everything else that is not a text.\n\n${familyTable(BOX_PROPERTIES)}`
  const texts = `## Texts\n\n${familyTable(TEXT_PROPERTIES)}`
  return `${[INTRODUCTION, boxes, texts, AROUND].join('\n\n')}\n`
}
