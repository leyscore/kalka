---
title: Kalka and Figma Files
description: What survives when a design goes from Figma to Kalka and back, and what to check.
---

# Kalka and Figma Files

Kalka opens `.fig` files, pastes layers from Figma, saves `.fig` files and copies layers for Figma. This page says what to expect of each direction. For the format itself, see [File Formats](./file-format).

## From Figma to Kalka

Layers arrive with their names, places, paints, strokes, effects, corners, masks and blend modes. So do auto layout and grid, constraints, text styles on any run of characters, vector shapes and boolean groups, components with their variants and properties, instances with what was changed on them, slots, styles, variables with their modes, prototype links, guides, annotations and export settings.

What differs:

- **The browser draws.** Text is measured by the browser and with the fonts you have, so a line can be a few pixels longer or shorter than in Figma. A missing font is named in a notice.
- **Auto layout is CSS.** Some details of Figma's layout have no equal, such as how a stretched fixed-size text counts in the width of its parent. The [architecture page](/development/architecture) lists them.
- **FigJam and Slides** are not editors that Kalka has. A file with connectors and shapes with text shows them. Of sticky notes, stamps, code blocks, tables and widgets, at most a plain rectangle is left on the canvas, and a paste leaves all of these out.
- **Libraries** published in Figma stay in Figma. The components a file uses came with it and work, but Kalka cannot fetch their updates. It has libraries of its own.
- **Comments** are on Figma's servers and not in the file.

## From Kalka to Figma

The other direction covers the same ground, and there are more things that only one side has:

| In Kalka                                               | In Figma                                                          |
| ------------------------------------------------------ | ----------------------------------------------------------------- |
| HTML tags, classes, and the code a page was written in | Not shown. Kalka finds them again in the file                     |
| Behaviours, such as a working switch                   | The component and its variants, which stand still                 |
| Shaders                                                | The fill that stands for them                                     |
| Kalka's own libraries                                  | Components in the file, not linked to a Figma library             |
| A layer resized inside an instance                     | At the size its component gives it, since Figma does not allow it |

Untouched parts of a file you opened are written back byte for byte, so what Kalka does not show is not lost by saving.

## What to check

Files with instances inside instances, resized or restyled at several levels, are where the two can disagree. After a save, open the copy in Figma and look at those first: text, colors, and layers that were hidden or swapped. Keep the original until you have.

If something is off, [open an issue](https://github.com/leyscore/kalka/issues) with the smallest file that shows it.
