# Renderer lifecycle and ownership

Kalka draws the canvas with the DOM. The CanvasKit renderer (`SkiaRenderer`) has no screen: it renders raster exports, thumbnails, previews and boolean geometry on a surface it is given, and loads only when a feature needs it. This page documents its resource ownership.

## CanvasKit ownership

CanvasKit objects are native/WASM resources and are not reclaimed reliably by JavaScript garbage collection. Ownership transfer must remain explicit.

| Resource                       | Created by       | Owner after success   | Released by                                                     |
| ------------------------------ | ---------------- | --------------------- | --------------------------------------------------------------- |
| Node picture                   | Shape recorder   | Node picture cache    | Node invalidation, font generation change, renderer destruction |
| Subtree picture                | Subtree recorder | Subtree picture cache | Scope change, node invalidation, renderer destruction           |
| CanvasKit path arrays          | Geometry builder | Owning geometry cache | Node invalidation or renderer destruction                       |
| Image filters and mask filters | Effect builders  | Filter caches         | Renderer destruction                                            |
| Surface                        | Caller           | Renderer              | `replaceSurface()` or renderer destruction                      |

Do not introduce generic disposal wrappers into per-node hot loops. Prefer narrow domain operations with obvious transfer points, and use `try/finally` around recorder, surface, paint-effect, and transform lifetimes.

## Performance-preserving refactors

Safe structural refactors may split modules, name state records, and document transitions. They must not change:

- Direct CanvasKit calls and preallocated temporary buffers in hot loops.
- Atomic isolation for masks, opacity, blend modes, and blur scopes.

Validate structural changes with focused renderer tests and the raster export snapshots.
