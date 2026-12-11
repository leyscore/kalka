import { useDebounceFn } from '@vueuse/core'
import { onBeforeUnmount, shallowRef, watch, type Ref } from 'vue'

import type { Size } from '@kalka/scene-graph/primitives'

import type { PreviewView } from '@/app/document/preview'
import type { PreviewArtboard } from '@/app/storage/document-previews'

/** Draws an artboard at `scale` device pixels per canvas unit; null where it cannot. */
export type DrawPreviewArtboard = (
  artboard: PreviewArtboard,
  scale: number
) => Promise<ImageBitmap | null>

/** An artboard drawn sharper than the preview's picture shows it. */
export interface SharpArtboard {
  artboard: PreviewArtboard
  /** Device pixels per canvas unit it was drawn at. */
  scale: number
  bitmap: ImageBitmap
}

/** How long the view rests before artboards are drawn again. */
const REST_MS = 150
/** Artboards drawn again at once, those nearest the middle of the view. */
const SHARP_ARTBOARDS = 24
/** The most pixels one artboard is drawn with. */
const SHARP_PIXELS = 4_000_000
/** How much sharper than the picture the view must ask for before artboards are drawn again. */
const SHARPER_BY = 1.5
/** A drawing this close to the scale asked for is kept. */
const SCALE_SLACK = 1.03

function onScreen(box: PreviewArtboard, at: PreviewView, size: Size): boolean {
  const left = at.panX + box.x * at.zoom
  const top = at.panY + box.y * at.zoom
  return (
    left < size.width &&
    top < size.height &&
    left + box.width * at.zoom > 0 &&
    top + box.height * at.zoom > 0
  )
}

function fromMiddle(box: PreviewArtboard, at: PreviewView, size: Size): number {
  const x = at.panX + (box.x + box.width / 2) * at.zoom - size.width / 2
  const y = at.panY + (box.y + box.height / 2) * at.zoom - size.height / 2
  return Math.hypot(x, y)
}

/**
 * Once a zoomed preview rests, draws the artboards the view shows from their display lists, so
 * they are sharp before the document is read. `pictureScale` is what the preview's one picture
 * holds, in pixels per canvas unit.
 */
export function usePreviewSharpening(options: {
  view: Ref<PreviewView | null>
  size: Ref<Size>
  artboards: () => readonly PreviewArtboard[]
  pictureScale: () => number
  draw: () => DrawPreviewArtboard | undefined
}) {
  const sharp = shallowRef<ReadonlyMap<string, SharpArtboard>>(new Map())
  let run = 0

  function wanted(at: PreviewView): PreviewArtboard[] {
    const size = options.size.value
    return options
      .artboards()
      .filter((box) => box.list !== undefined && onScreen(box, at, size))
      .sort((a, b) => fromMiddle(a, at, size) - fromMiddle(b, at, size))
      .slice(0, SHARP_ARTBOARDS)
  }

  /** Keeps the drawings of `kept` and lets the others go. */
  function keepOnly(kept: readonly PreviewArtboard[]): void {
    const ids = new Set(kept.map((box) => box.id))
    const next = new Map<string, SharpArtboard>()
    for (const [id, drawn] of sharp.value) {
      if (ids.has(id)) next.set(id, drawn)
      else drawn.bitmap.close()
    }
    sharp.value = next
  }

  async function sharpen(): Promise<void> {
    const at = options.view.value
    const draw = options.draw()
    if (!at || !draw) return
    const current = ++run
    const asked = at.zoom * window.devicePixelRatio
    const boxes = asked > options.pictureScale() * SHARPER_BY ? wanted(at) : []
    keepOnly(boxes)
    for (const box of boxes) {
      const scale = Math.min(asked, Math.sqrt(SHARP_PIXELS / (box.width * box.height)))
      const had = sharp.value.get(box.id)
      if (had && had.scale * SCALE_SLACK >= scale) continue
      const bitmap = await draw(box, scale)
      if (current !== run) {
        bitmap?.close()
        return
      }
      if (!bitmap) continue
      had?.bitmap.close()
      sharp.value = new Map(sharp.value).set(box.id, { artboard: box, scale, bitmap })
    }
  }

  const rested = useDebounceFn(() => void sharpen(), REST_MS)
  watch([options.view, options.size], () => void rested())

  onBeforeUnmount(() => {
    run++
    for (const drawn of sharp.value.values()) drawn.bitmap.close()
  })

  return { sharp }
}
