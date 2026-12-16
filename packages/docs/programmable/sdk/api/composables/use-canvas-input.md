---
title: useCanvasInput
description: Wire canvas pointer input, dragging, selection, resize, rotation, and tool behavior.
---

# useCanvasInput

`useCanvasInput()` connects pointer and mouse interaction to the editor canvas.

It handles interaction concerns like:

- selection
- dragging
- resize
- rotation
- panning
- pen/draw flows
- text editing interaction
- scope-aware hit testing

## Usage

This composable is typically paired with `useDomScene()` and the label hit tests of `useSVGOverlay()`.

```ts
useCanvasInput(
  canvasRef,
  editor,
  hitTestSectionTitle,
  hitTestComponentLabel,
  hitTestFrameTitle,
)
```

## Basic example

```ts
useDomScene(sceneRef, editor)
const overlay = useSVGOverlay(overlayRef, editor)

useCanvasInput(
  canvasRef,
  editor,
  overlay.hitTestSectionTitle,
  overlay.hitTestComponentLabel,
  overlay.hitTestFrameTitle,
)
```

## Practical examples

### Track cursor movement in canvas space

```ts
useCanvasInput(
  canvasRef,
  editor,
  hitTestSectionTitle,
  hitTestComponentLabel,
  hitTestFrameTitle,
  (cx, cy) => {
    console.log(cx, cy)
  },
)
```

## Notes

This composable is lower-level than most panel logic. It is best suited for editor shells and canvas containers.

## Related APIs

- [useDomScene](./use-dom-scene)
- [useEditor](./use-editor)
