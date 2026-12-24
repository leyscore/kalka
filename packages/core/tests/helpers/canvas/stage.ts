import type { CanvasKit, Surface } from 'canvaskit-wasm'

import { initCanvasKit } from '@kalka/core/io'
import type { Effect, Fill, NodeType, SceneNode, Stroke } from '@kalka/scene-graph'
import { SceneGraph } from '@kalka/scene-graph'
import type { Color } from '@kalka/scene-graph/primitives'

import { SkiaRenderer } from '#core/canvas/renderer'

export const RED: Color = { r: 1, g: 0, b: 0, a: 1 }
export const GREEN: Color = { r: 0, g: 1, b: 0, a: 1 }
export const BLUE: Color = { r: 0, g: 0, b: 1, a: 1 }
export const INK: Color = { r: 0, g: 0, b: 0, a: 1 }

export function solid(color: Color, extra: Partial<Fill> = {}): Fill {
  return { type: 'SOLID', color, opacity: 1, visible: true, ...extra }
}

/** A gradient from the left edge to the right, unless `extra` turns it. */
export function fade(from: Color, to: Color, extra: Partial<Fill> = {}): Fill {
  const gradientStops = [from, to].map((color, position) => ({ color, position }))
  const gradientTransform = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
  return { ...solid(INK), type: 'GRADIENT_LINEAR', gradientStops, gradientTransform, ...extra }
}

export function line(color: Color, weight: number, extra: Partial<Stroke> = {}): Stroke {
  return { ...solid(color), weight, align: 'CENTER', ...extra }
}

export function effect(type: Effect['type'], extra: Partial<Effect> = {}): Effect {
  return { type, color: INK, offset: { x: 0, y: 0 }, radius: 0, spread: 0, visible: true, ...extra }
}

/** What was drawn, read back as straight RGBA. */
export class Drawing {
  constructor(
    private readonly bytes: Uint8Array,
    private readonly width: number
  ) {}

  at(x: number, y: number): number[] {
    const start = (y * this.width + x) * 4
    return Array.from(this.bytes.slice(start, start + 4))
  }

  alpha(x: number, y: number): number {
    return this.at(x, y)[3]
  }

  /** How many pixels `matches`, out of all of them or of the columns from `left` to `right`. */
  count(matches: (rgba: number[]) => boolean, left = 0, right = this.width): number {
    let found = 0
    for (let index = 0; index < this.bytes.length / 4; index++) {
      const x = index % this.width
      if (x < left || x >= right) continue
      if (matches(this.at(x, Math.floor(index / this.width)))) found++
    }
    return found
  }

  /** The box around everything drawn: left, top, right and bottom, the last two past the end. */
  inkBox(minAlpha = 128): number[] {
    const xs: number[] = []
    const ys: number[] = []
    for (let index = 0; index < this.bytes.length / 4; index++) {
      if (this.bytes[index * 4 + 3] < minAlpha) continue
      xs.push(index % this.width)
      ys.push(Math.floor(index / this.width))
    }
    if (xs.length === 0) return []
    const least = (all: number[]) => all.reduce((a, b) => Math.min(a, b))
    const most = (all: number[]) => all.reduce((a, b) => Math.max(a, b))
    return [least(xs), least(ys), most(xs) + 1, most(ys) + 1]
  }
}

/** A page and a renderer to draw it with, one page pixel to one of the drawing's. */
export class Stage {
  readonly graph = new SceneGraph()
  readonly pageId = this.graph.getPages()[0].id

  constructor(
    readonly ck: CanvasKit,
    readonly renderer: SkiaRenderer,
    readonly surface: Surface,
    private readonly size: { width: number; height: number }
  ) {}

  add(type: NodeType, props: Partial<SceneNode>, parentId = this.pageId): SceneNode {
    return this.graph.createNode(type, parentId, props)
  }

  draw(): Drawing {
    const { ck, surface, size } = this
    const canvas = surface.getCanvas()
    canvas.clear(ck.TRANSPARENT)
    this.renderer.renderSceneToCanvas(canvas, this.graph, this.pageId)
    surface.flush()
    const image = surface.makeImageSnapshot()
    try {
      const bytes = image.readPixels(0, 0, {
        ...size,
        colorType: ck.ColorType.RGBA_8888,
        alphaType: ck.AlphaType.Unpremul,
        colorSpace: ck.ColorSpace.SRGB
      })
      if (!(bytes instanceof Uint8Array)) throw new Error('The drawing cannot be read back')
      return new Drawing(bytes.slice(), size.width)
    } finally {
      image.delete()
    }
  }
}

/** Runs `use` with a stage of its own, and frees it. */
export async function withStage<T>(
  use: (stage: Stage) => T | Promise<T>,
  { width = 100, height = 100 } = {}
): Promise<T> {
  const ck = await initCanvasKit()
  const surface = ck.MakeSurface(width, height)
  if (!surface) throw new Error('No surface to draw on')
  const renderer = new SkiaRenderer(ck, surface)
  try {
    return await use(new Stage(ck, renderer, surface, { width, height }))
  } finally {
    renderer.destroy()
  }
}
