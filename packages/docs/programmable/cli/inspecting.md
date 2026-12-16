---
title: Inspecting Files
description: Browse node trees, search by name or type, and dig into properties from the terminal.
---

# Inspecting Files

The CLI lets you explore design documents without opening the editor. Every command also works on the live app — just omit the file argument.

::: tip Run it

The CLI is not published under the Kalka name yet. From a checkout, `bun kalka <command>` runs it; the examples below use its command name, `kalka`.

```sh
bun kalka --help
```

:::

## Document Info

Get a quick overview — page count, total nodes, fonts used, file size:

```sh
kalka info design.fig
```

## Font Diagnostics

Report requested font faces, available sources, substitutions, and affected layers:

```sh
kalka fonts design.fig
kalka fonts design.fig --json
kalka fonts --document-id tab-123 --page-id 0:1
```

File mode checks all document pages using the CLI host's available fonts without downloading online fonts. Live mode reports the targeted app document/page, whose loaded fonts may differ from the CLI host. Faces are reported as `available`, `substituted`, or `unresolved`; JSON output includes `faithful`, `faces`, and `issues`.

Use [export font policies](./exporting#font-substitution-policy) to warn about or reject substitutions during file-backed raster and PDF exports.

## Node Tree

Print the full node hierarchy:

```sh
kalka tree design.fig
```

```
[0] [page] "Getting started" (0:46566)
  [0] [section] "" (0:46567)
    [0] [frame] "Body" (0:46568)
      [0] [frame] "Introduction" (0:46569)
        [0] [frame] "Introduction Card" (0:46570)
          [0] [frame] "Guidance" (0:46571)
```

## Find Nodes

Search by type:

```sh
kalka find design.fig --type TEXT
```

Search by name:

```sh
kalka find design.fig --name "Button"
```

Both flags can be combined to narrow results further.

## Query with XPath

Use XPath selectors to find nodes by type, attributes, and tree structure:

```sh
kalka query design.fig "//FRAME"
```

### Useful patterns

**By type:**

```sh
kalka query design.fig "//TEXT"                    # All text nodes
kalka query design.fig "//COMPONENT"               # All components
kalka query design.fig "//INSTANCE"                # All instances
```

**By attributes:**

```sh
kalka query design.fig "//FRAME[@width < 300]"                # Frames under 300px wide
kalka query design.fig "//*[@cornerRadius > 0]"               # Rounded corners
kalka query design.fig "//*[@visible = false]"                # Hidden nodes
kalka query design.fig "//TEXT[@fontSize >= 24]"              # Large text
kalka query design.fig "//*[@opacity < 1]"                    # Semi-transparent nodes
```

**By name and text content:**

```sh
kalka query design.fig "//TEXT[contains(@name, 'Button')]"    # Name contains 'Button'
kalka query design.fig "//TEXT[contains(@text, 'Hello')]"     # Text content contains 'Hello'
```

**By hierarchy:**

```sh
kalka query design.fig "//SECTION//TEXT"            # Text inside sections
kalka query design.fig "//FRAME/TEXT"               # Direct text children of frames
kalka query design.fig "//COMPONENT_SET//INSTANCE"  # Instances inside component sets
```

### Queryable attributes

`name`, `width`, `height`, `x`, `y`, `visible`, `opacity`, `cornerRadius`, `fontSize`, `fontFamily`, `fontWeight`, `layoutMode`, `itemSpacing`, `paddingTop`, `paddingRight`, `paddingBottom`, `paddingLeft`, `strokeWeight`, `rotation`, `locked`, `blendMode`, `text`, `lineHeight`, `letterSpacing`

### Example output

```
  Found 5 nodes

[0] [frame] "Logo  92×32" (0:9)
[1] [frame] "logo-short-6  31×32" (0:10)
[2] [frame] "wrapper  128×73" (0:20)
[3] [frame] "pen-drawing  148×52" (0:21)
[4] [frame] "surprised-emoji  32×32" (0:26)
```

## Node Details

Inspect all properties of a specific node by its ID:

```sh
kalka node design.fig --id 1:23
```

## Pages

List all pages in the document:

```sh
kalka pages design.fig
```

## Variables

List design variables and their collections:

```sh
kalka variables design.fig
```

## Live App Mode

When the desktop app is running, omit the file argument — the CLI connects via RPC and operates on the live canvas:

```sh
kalka documents list    # list open document/page IDs
kalka tree              # inspect the active live document
kalka tree --document-id tab-123 --page-id 0:1
kalka eval --document-id tab-123 --page-id 0:1 -c "..."
```

Use `kalka documents list --json` in agent workflows, then pass `--document-id` and `--page-id` explicitly instead of relying on the visible active tab/page. To open, save, switch, and close documents, undo, change settings, or call any editor tool, see [Controlling the App](/programmable/cli/app-control).

## Lint Designs

Check documents for naming, layout, structure, and accessibility issues:

```sh
kalka lint design.fig
kalka lint design.pen --preset strict
kalka lint design.fig --rule color-contrast
kalka lint design.fig --list-rules
kalka lint design.fig --fix -o fixed.fig
```

Use `--json` for machine-readable output; each message carries its `fix` and `suggestions` as data. `--fix` applies the safe fixes — binding colors to the color variable they match and rounding geometry to whole pixels — and writes the result to the `.fig` file given with `-o`.

### Checks against a design system

Once a document has a design system, such as the one Kalka makes from an imported site, the check reads it from the document:

- `consistent-spacing`, `consistent-radius` and `consistent-font-size` compare gaps, padding, corner radii and text sizes with the number variables scoped to gap, corner radius and font size. A value equal to a variable gets a safe fix that binds it; any other value gets the suggestion **Use** the nearest variable, which changes the value and binds it. Without such variables, spacing and radius fall back to the 4 px scale and text sizes are not checked.
- `no-detached-instances` reports a frame that has the structure and classes of a component in the document, with the suggestion to replace it with an instance. Its text and colors become overrides, so the content stays as it was. The `strict` preset also reports frames named like a component (`byName`).

## Design Systems from a Site

After a site opens from a link, a notification offers **Make design system**; right-clicking an imported artboard offers the same. It adds a **System** page in one undo step:

- a variable collection named after the site: the colors the layers really use, grouped and named by hue and lightness (`Color/Indigo/600`), text sizes (`Font size/base`, `lg`, `xl`…), fonts, spacing, and corner radii, each scoped so the property pickers offer it;
- effect styles for the shadows;
- components for the site's buttons, fields and cards, with every copy on the imported artboard replaced by an instance;
- the imported layers bound to those variables, so changing a variable changes the site.

When the document's folder has agent instructions, a second notification offers **Use this system from now on**, which adds a rule to `instructions/rules.md` so agents design new pages with the system's variables and components. The design check then reports what a new page uses outside it. In the editor, `createDesignSystem(rootIds)` does the same from code and returns `null` when the layers hold nothing to extract.

## JSON Output

All commands support `--json` for machine-readable output — pipe into `jq`, feed to CI scripts, or process with other tools:

```sh
kalka tree design.fig --json | jq '.[] | .name'
```
