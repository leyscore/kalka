import type { Canvas, CanvasKit, SkPicture } from 'canvaskit-wasm'

import type { VisualBounds } from '@kalka/scene-graph/geometry'

import type { SkiaRenderer } from '#core/canvas/renderer'

/** Records what `draw` draws inside `bounds`. The picture is the caller's to delete. */
export function recordPicture(
  ck: CanvasKit,
  bounds: Float32Array,
  draw: (canvas: Canvas) => void
): SkPicture {
  const recorder = new ck.PictureRecorder()
  try {
    draw(recorder.beginRecording(bounds))
    return recorder.finishRecordingAsPicture()
  } finally {
    recorder.delete()
  }
}

/** The same, for bounds on the page. */
export function recordWorldPicture(
  { ck }: SkiaRenderer,
  { minX, minY, maxX, maxY }: VisualBounds,
  draw: (canvas: Canvas) => void
): SkPicture {
  return recordPicture(ck, ck.LTRBRect(minX, minY, maxX, maxY), draw)
}

/** A layer's drawing to record, and the child it is drawn from too, such as a shadow's shape. */
export interface LayerDrawing {
  bounds: Float32Array
  follows?: string
  draw: (canvas: Canvas) => void
}

interface KeptPicture {
  picture: SkPicture
  fonts: number
  follows?: string
}

/** The pictures of layers that are slow to draw, until the layer or the loaded fonts change. */
export class LayerPictures {
  private readonly kept = new Map<string, KeptPicture>()

  constructor(private readonly ck: CanvasKit) {}

  /** The picture of `nodeId` in the fonts of generation `fonts`, recorded if there is none. */
  get(nodeId: string, fonts: number, describe: () => LayerDrawing): SkPicture {
    const known = this.kept.get(nodeId)
    if (known?.fonts === fonts) return known.picture
    this.forget(nodeId)
    const { bounds, follows, draw } = describe()
    const picture = recordPicture(this.ck, bounds, draw)
    this.kept.set(nodeId, { picture, fonts, follows })
    return picture
  }

  /** Drops every picture `nodeId` is in. */
  drop(nodeId: string): void {
    this.forget(nodeId)
    for (const [id, { follows }] of this.kept) if (follows === nodeId) this.forget(id)
  }

  clear(): void {
    for (const id of this.kept.keys()) this.forget(id)
  }

  private forget(nodeId: string): void {
    this.kept.get(nodeId)?.picture.delete()
    this.kept.delete(nodeId)
  }
}
