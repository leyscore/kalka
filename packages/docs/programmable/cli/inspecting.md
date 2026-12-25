---
title: Inspecting Files
description: See what a design file holds, find layers, audit its values and check it, from a terminal.
---

# Inspecting Files

These commands read a design and change nothing. Give them a `.fig` or `.kalka` file or a [Kalka folder](/reference/kalka-folder), or no file at all to read the document open in the desktop app. All of them take `--json`; the [CLI reference](/reference/cli) has the other options.

## An unknown file

Start wide, then narrow down:

```sh
kalka info landing.fig              # how many pages and layers, which fonts
kalka pages landing.fig             # the pages
kalka tree landing.fig --depth 2    # the layers of the first page, two levels down
kalka node landing.fig --id 1:23    # everything about one layer
kalka variables landing.fig         # its variables, by collection
```

`tree` prints an ID beside each layer. That ID is what `node`, `export --node` and `diff` ask for.

## Finding layers {#query-with-xpath}

`find` looks for part of a name, a type, or both:

```sh
kalka find landing.fig --name button --type INSTANCE
```

`query` takes an [XPath](https://developer.mozilla.org/en-US/docs/Web/XPath) selector for anything finer. The elements are layer types and the attributes are properties of the layer:

| To find                                        | Selector                             |
| ---------------------------------------------- | ------------------------------------ |
| Text under 12 px                               | `//TEXT[@fontSize < 12]`             |
| Hidden layers                                  | `//*[@visible = false]`              |
| Text that says “Sign in” somewhere             | `//TEXT[contains(@text, 'Sign in')]` |
| Instances placed right inside a section        | `//SECTION/INSTANCE`                 |
| Frames that lay their children out in a column | `//FRAME[@layoutMode = 'VERTICAL']`  |

A selector can test `name`, `text`, `visible`, `locked`, `x`, `y`, `width`, `height`, `rotation`, `opacity`, `blendMode`, `cornerRadius`, `strokeWeight`, `layoutMode`, `itemSpacing`, the four `padding…` sides, `fontFamily`, `fontSize`, `fontWeight`, `lineHeight` and `letterSpacing`.

## Fonts {#font-diagnostics}

`kalka fonts` lists the font faces the text asks for and what each one gets on this computer: `available`, `substituted` by another face, or `unresolved`. For a file it only looks at the fonts already here and downloads none. For the document in the app it reports what the app has loaded, which can be more.

An export can stop, warn or carry on when a face is missing; see [missing fonts](./exporting#font-substitution-policy).

## Auditing values

The `analyze` commands count what a design really uses, most used first:

| Command              | Shows                                                                                    |
| -------------------- | ---------------------------------------------------------------------------------------- |
| `analyze colors`     | Each color with its number of uses; `--similar` groups the ones that are nearly the same |
| `analyze typography` | Each family, size and weight; `--group-by size` for the sizes alone                      |
| `analyze spacing`    | Gaps and paddings, and those that miss the grid (`--grid 4`)                             |
| `analyze clusters`   | Structures repeated often enough to deserve a component                                  |
| `analyze overlaps`   | Layers that cover each other or stick out of their parent                                |

A gray used twice beside another used two thousand times is usually a mistake. So is the one 13 px gap in a file of 8, 16 and 24.

## Design check {#lint-designs}

`kalka lint` runs the same check as the editor's design check, on names, structure, layout, consistency and accessibility:

```sh
kalka lint landing.fig                          # the recommended rules
kalka lint landing.fig --preset accessibility   # or strict
kalka lint landing.fig --rule color-contrast
kalka lint landing.fig --fix -o fixed.fig       # apply the fixes that cannot surprise
kalka lint landing.fig --list-rules
```

`--fix` binds a color to the variable that has the same value and rounds geometry to whole pixels. Everything else is left to you, as a suggestion in the report.

Some rules compare the design with its own system:

- Gaps, paddings, corner radii and text sizes are held against the number variables scoped to them. A value that equals a variable can be bound by `--fix`; another gets the nearest variable as a suggestion. A document without such variables has its spacing and radii checked against steps of 4 px, and its text sizes not at all.
- `no-detached-instances` finds a frame built like one of the document's components and suggests an instance in its place, with its text and colors kept as overrides. The `strict` preset also goes by the frame's name.

Some look at how people reach the design. They only inform in the recommended preset, and are errors in `accessibility`:

- `image-description` finds the images nobody has described, nor said to be only decoration.
- `touch-target-spacing` finds small buttons and links that a finger could take for one another.
- `reading-order` finds the layers of a frame that a keyboard or a screen reader reaches in another order than the eye. `--fix` puts them in order, except where a shadow or a turned layer could then be drawn over another: that one is a suggestion.

## A design system from a site

When you open a site from its link, Kalka offers **Make design system**, and so does a right-click on the imported artboard. One undo step adds a **System** page with the site's colors, text sizes, fonts, spacing and radii as variables, its shadows as styles, and its buttons, fields and cards as components. The imported page is bound to all of it, so changing a variable changes the page, and `kalka lint` measures new pages against it.

If the document's folder has instructions for agents, Kalka then offers **Use for new designs**, which writes that rule in `instructions/rules.md`.

## In scripts

`--json` gives a script the data in place of the report:

```sh
kalka lint landing.fig --json > lint.json
kalka analyze colors landing.fig --json | jq '.colors | length'
```
