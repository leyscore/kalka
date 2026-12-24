---
title: Comparing Designs
description: See what changed between two layers or two files, and carry the changes over as a patch.
---

# Comparing Designs

`kalka diff` answers three questions: what changed in the structure, what changed in the picture, and how to make the same change elsewhere.

## Two versions of a file

```sh
kalka diff files landing-v1.fig landing-v2.fig
```

Pages and layers are matched by their names, since the same layer has another ID in another file. Like `diff`, the command exits with 0 when the files say the same and 1 when they differ, and with 2 when it could not compare. A page that only one of the files has is named, not listed layer by layer.

A design saved as a [Kalka folder](/reference/kalka-folder) can also go through `git diff`.

## Two layers {#patches}

```sh
kalka diff create landing.fig --from 1:23 --to 1:87 > card.diff
```

The result is a patch that would make the first layer like the second:

```diff
@@ /Card/Title #1:25
-size={16}
+size={18}
@@ /Card/Note #1:27 removed
@@ /Card/Avatar #1:28 moved to 0
@@ /Card/Date added to #1:23 at 2
+<Text name="Date" size={12}>3 May</Text>
```

A hunk is headed by the path of a layer, for you, and its ID, for Kalka. The attributes are those of [design JSX](../jsx-renderer). Children are matched by name, so putting them in another order counts as moves.

`diff jsx` compares the same two layers as text, which is easier to read and cannot be applied.

## Applying a patch

```sh
kalka diff apply card.diff landing.fig --dry-run
kalka diff apply card.diff landing.fig --write
```

A patch goes in whole or not at all. If a layer no longer has the values on the `-` lines, nothing changes, unless you add `--force`. Only the attributes the patch names are touched: IDs, links to components and anything JSX does not describe stay.

To write a patch without a second layer, say what to set. This prints the change and makes none:

```sh
kalka diff show 1:25 landing.fig --attributes 'size={18} weight={600}'
```

## Two pictures {#visual-diff}

```sh
kalka diff visual landing.fig --from 1:23 --to 1:87 -o diff.png
```

`diff.png` shows the first layer faded, with every pixel that differs in red. The report gives the share of pixels that changed and the area they are in. Raise `--threshold` if smoothed edges get in the way.

Agents have the same comparisons as [tools](/reference/mcp-tools), and `diff_visual` hands them the picture.
