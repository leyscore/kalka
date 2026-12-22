---
title: Skia
description: What Kalka still draws with Skia, who frees its memory, and which layers can become a path.
---

# Skia

The browser draws the canvas. Skia, as the CanvasKit build in WebAssembly, does what is left: images exported outside the desktop app, thumbnails, and shapes computed from other shapes. `SkiaRenderer` in `packages/core/src/canvas` is the door to it, and it loads when something first needs it.

## Memory

Objects from CanvasKit live in WebAssembly memory, where no garbage collector passes. Each one has to be freed by `delete()`, by one owner:

- `SkiaRenderer` owns its surface, its fonts and its caches. `destroy()` frees them all, and a second call does nothing.
- `LayerPictures` keeps drawings of layers that are slow to draw. It frees one when the layer, a layer drawn with it or the loaded fonts change.
- `NodePaths`, `FillImages`, `FilterCache` and `ThickGlyphs` own what they hand out. Do not free what you got from them.
- A path or a picture that a function builds and returns is the caller's. The comment on the function says so when the name does not.

Free what you make on every way out, in a `finally` or by a `discard()` such as `JoinedPath`'s. To draw layers in another state than the document's, borrow a renderer with `withSpareRenderer`: the caches go by layer id, and the wrong state would stay in the editor's.

Drawing runs for every layer, so brushes, matrices and gradients are reused from one to the next. Keep it that way when you change that code, and compare the raster snapshots after.

## Shapes from shapes

Four commands end up in the same few functions of `boolean.ts` and `flatten.ts`:

| Command                             | Result                                                    |
| ----------------------------------- | --------------------------------------------------------- |
| Union, Subtract, Intersect, Exclude | A group that keeps its layers and draws their combination |
| Flatten                             | One vector, in the fills of the first layer               |
| Outline stroke                      | One vector of what the strokes cover, in their colors     |
| Outline text                        | One vector of the letters                                 |

Each layer gives a path: its own shape, its strokes, and for a frame or a group, the layers that show inside it. `canMakeBooleanSourceNode` says beforehand whether it can, and the menus, the tools and `figma.flatten` all ask it. The answer is no for:

- a layer with an image showing in its fills, since a picture has no outline;
- a section or a component set;
- a text that Kalka cannot outline, and `getTextOutlineSupport` gives the reason: no font, a character that no loaded font draws, or a script whose letters join or reorder, such as Arabic, Hebrew or Devanagari. Letters are set one after the other here, which would write those wrong.

One layer that cannot refuses the whole command, rather than leaving a hole in the result.

A script without a renderer has no paths to combine. There, `figma.flatten` gives an empty vector with the box of the first layer. Call `setRenderer` on the API first to get the real shape.
