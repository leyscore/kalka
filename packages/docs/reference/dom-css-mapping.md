---
title: Layers and CSS
description: Which CSS properties carry which fields of a layer, when Kalka reads a page and when it writes one.
---

# Layers and CSS

A layer is a web element in the making. One table says how its fields and CSS stand for each other, and everything goes through it: the canvas, HTML and Tailwind export, HTML import, a page of a Kalka folder, and the styles an agent edits. A row below is a family of that table: the properties on the left carry the fields on the right, in both directions.

Some fields are listed because the CSS depends on them without holding them. A gradient's angle, for example, depends on the size of the box.

## Boxes

Frames, components, shapes and everything else that is not a text.

| What | CSS | Fields of the layer |
| --- | --- | --- |
| Size | `width`, `height`, `aspect-ratio` | `type`, `layoutMode`, `layoutGrow`, `layoutAlignSelf`, `primaryAxisSizing`, `counterAxisSizing`, `textAutoResize`, `width`, `height`, `layoutPositioning`, `horizontalConstraint`, `verticalConstraint` |
| Position | `position`, `left`, `top`, `right`, `bottom` | `layoutPositioning`, `layoutMode`, `type`, `childIds`, `x`, `y`, `width`, `height`, `horizontalConstraint`, `verticalConstraint` |
| Size constraints | `min-width`, `max-width`, `min-height`, `max-height` | `minWidth`, `maxWidth`, `minHeight`, `maxHeight` |
| Fills | `background-color`, `background-image`, `background-blend-mode` | `fills`, `width`, `height` |
| Image | `aspect-ratio`, `object-fit` | `fills`, `width`, `height` |
| Shader fallback | `background-image` | `shader`, `fills` |
| Stroke | `border`, `border-top`, `border-style`, `border-color`, `border-width`, `border-top-width`, `border-top-color`, `border-top-style`, `border-right-width`, `border-right-color`, `border-right-style`, `border-bottom-width`, `border-bottom-color`, `border-bottom-style`, `border-left-width`, `border-left-color`, `border-left-style`, `outline`, `outline-offset` | `strokes`, `strokeWeight`, `strokeAlign`, `strokesIncludedInLayout`, `dashPattern`, `type`, `independentStrokeWeights`, `borderTopWeight`, `borderRightWeight`, `borderBottomWeight`, `borderLeftWeight` |
| Effects | `box-shadow`, `filter`, `backdrop-filter` | `effects`, `fills`, `width`, `height` |
| Opacity | `opacity` | `opacity` |
| Blend mode | `mix-blend-mode` | `blendMode` |
| Corner radii | `border-radius`, `border-top-left-radius`, `border-top-right-radius`, `border-bottom-right-radius`, `border-bottom-left-radius` | `type`, `independentCorners`, `cornerRadius`, `topLeftRadius`, `topRightRadius`, `bottomRightRadius`, `bottomLeftRadius` |
| Smooth corners | `border-shape` | `type`, `cornerSmoothing`, `independentCorners`, `cornerRadius`, `topLeftRadius`, `topRightRadius`, `bottomRightRadius`, `bottomLeftRadius`, `width`, `height` |
| Clip content | `overflow` | `clipsContent` |
| Layout child | `align-self`, `flex-grow`, `flex-basis`, `flex-shrink`, `grid-column`, `grid-column-start`, `grid-row`, `grid-row-start`, `justify-self`, `transform`, `transform-origin` | `layoutAlignSelf`, `layoutPositioning`, `layoutGrow`, `gridPosition`, `gridChildHorizontalAlign`, `rotation`, `flipX`, `flipY`, `type`, `layoutMode`, `minWidth`, `minHeight` |
| Direction | `direction` | `layoutDirection` |
| Layout container | `display`, `flex-direction`, `justify-content`, `align-items`, `flex-wrap`, `align-content`, `gap`, `row-gap`, `column-gap`, `grid-template-columns`, `grid-template-rows`, `padding`, `padding-block`, `padding-inline`, `padding-top`, `padding-right`, `padding-bottom`, `padding-left` | `layoutMode`, `primaryAxisAlign`, `counterAxisAlign`, `layoutWrap`, `counterAxisAlignContent`, `itemSpacing`, `counterAxisSpacing`, `paddingTop`, `paddingRight`, `paddingBottom`, `paddingLeft`, `gridTemplateColumns`, `gridTemplateRows`, `gridColumnGap`, `gridRowGap` |
| Content sizing | None: the parent decides | `type`, `layoutMode`, `layoutGrow`, `layoutAlignSelf`, `primaryAxisSizing`, `counterAxisSizing`, `textAutoResize`, `width`, `height` |

## Texts

| What | CSS | Fields of the layer |
| --- | --- | --- |
| Size | `width`, `height`, `aspect-ratio` | `type`, `layoutMode`, `layoutGrow`, `layoutAlignSelf`, `primaryAxisSizing`, `counterAxisSizing`, `textAutoResize`, `width`, `height`, `layoutPositioning`, `horizontalConstraint`, `verticalConstraint` |
| Position | `position`, `left`, `top`, `right`, `bottom` | `layoutPositioning`, `layoutMode`, `type`, `childIds`, `x`, `y`, `width`, `height`, `horizontalConstraint`, `verticalConstraint` |
| Layout child | `align-self`, `flex-grow`, `flex-basis`, `flex-shrink`, `grid-column`, `grid-column-start`, `grid-row`, `grid-row-start`, `justify-self`, `transform`, `transform-origin` | `layoutAlignSelf`, `layoutPositioning`, `layoutGrow`, `gridPosition`, `gridChildHorizontalAlign`, `rotation`, `flipX`, `flipY`, `type`, `layoutMode`, `minWidth`, `minHeight` |
| Text direction | `direction` | `textDirection`, `text` |
| Text fills | `color`, `background-color`, `background-image`, `background-blend-mode`, `-webkit-background-clip`, `background-clip` | `fills`, `width`, `height` |
| Font | `font-family`, `font-size`, `font-weight`, `font-style`, `line-height`, `letter-spacing` | `fontFamily`, `fontWeight`, `italic`, `fontSize`, `lineHeight`, `lineHeightUnit`, `letterSpacing`, `letterSpacingUnit` |
| Text align | `text-align` | `textAlignHorizontal` |
| Text vertical align | `align-content` | `textAlignVertical` |
| Opacity | `opacity` | `opacity` |
| Blend mode | `mix-blend-mode` | `blendMode` |
| Text shadow | `text-shadow` | `effects` |
| Text decoration | `text-decoration-line`, `text-transform` | `textDecoration`, `textCase` |
| Text wrap | `white-space`, `overflow`, `text-overflow`, `display`, `-webkit-box-orient`, `-webkit-line-clamp` | `maxLines`, `textAutoResize`, `textTruncation`, `lineHeight`, `height` |
| Content sizing | None: the parent decides | `type`, `layoutMode`, `layoutGrow`, `layoutAlignSelf`, `primaryAxisSizing`, `counterAxisSizing`, `textAutoResize`, `width`, `height` |

## What CSS cannot say with one property

- **Colors** are written as hex, or as `rgba` when they let something through. A field bound to a variable is written as `var(--name)` wherever that draws the same.
- **Noise, texture, glass, progressive blurs and image adjustments** have no CSS function. They become SVG filters inside a `data:` address, in `filter` or `backdrop-filter`.
- **Masks, patterns, hover and other states, breakpoints and animations** are not in the table. The code that writes the page adds them, in `packages/dom-css/src/export`.
- **Vectors and boolean groups** become an `<svg>`.
- **Declarations that no field holds** stay with the layer as written, and come back in the page.

## Tailwind

Tailwind classes come from this same CSS. A page kept as HTML has code of its own, so its Tailwind starts from that code instead: every element stays, its rules become utilities on the elements they match, and states, media queries and pseudo-elements become variants. Where Tailwind orders two utilities against the cascade of the page, the winning one takes `!`. What no utility can say (`@keyframes`, `@font-face`, `::selection`) stays in a leading `<style>`.

## Reading CSS

In the app, a browser reads the page: it lays the document out in an isolated frame, and Kalka takes the computed styles and boxes. That is the reference.

Where there is no browser, as in the command line and in tests, a smaller reader does the work. It knows ordinary selectors, the cascade, variables, the usual shorthands and `calc()` products as Tailwind writes them. It treats every media query as true, and it does not lay anything out. When a page matters, import it in the app.

An image given by a `data:` address becomes a fill of the document. One given by a web address keeps that address, for the page to be written back with it.
