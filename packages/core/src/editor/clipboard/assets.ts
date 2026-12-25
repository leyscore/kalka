import { compact } from 'es-toolkit/array'
import { sumBy } from 'es-toolkit/math'

import type { Fill } from '@kalka/scene-graph'
import { getWorldMatrix } from '@kalka/scene-graph/coordinate'
import Matrix from '@kalka/scene-graph/matrix'
import type { Rect, Size, Vector } from '@kalka/scene-graph/primitives'

import { resolvePasteTarget } from '#core/editor/clipboard/paste/target'
import { coveringFill, storeImage } from '#core/editor/images'
import type { EditorContext } from '#core/editor/types'
import { SVGDrawing, isSVGMarkup } from '#core/io/formats/svg'
import { computeAllLayouts } from '#core/layout'

import { recordPaste } from './history'
import { placedImageSize } from './image-size'

/** Space left between files placed at once, in a row. */
const FILE_GAP = 20

const PICTURE_TYPES = new Set(['png', 'jpeg', 'webp', 'gif', 'avif'].map((name) => `image/${name}`))

/**
 * A video file read by the browser, which Core cannot decode: its clip, the frame shown where
 * it does not play, and its size.
 */
export interface PreparedVideo extends Size {
  name: string
  bytes: Uint8Array
  poster: Uint8Array
}

/** Something read and ready to become a layer. */
interface Placeable extends Size {
  /** The fonts its text is measured with, loaded before it is placed. */
  fonts?: SVGDrawing['fonts']
  /** Creates its layer and returns that layer's id, or nothing when there is nothing to draw. */
  create: (parentId: string, at: Vector) => string | undefined
}

const isPicture = ({ type }: File) => PICTURE_TYPES.has(type)

/** Some drag sources leave the type out, so the name tells. */
const isSVG = ({ name, type }: File) =>
  type === 'image/svg+xml' || (!type && name.toLowerCase().endsWith('.svg'))

export function createClipboardAssetActions(ctx: EditorContext) {
  const store = (bytes: Uint8Array) => storeImage(ctx.graph, bytes)

  /** A rectangle the size of a picture, named after its file and filled with it. */
  function pictureLayer(
    { name, width, height }: Pick<PreparedVideo, 'name' | keyof Size>,
    media: () => Parameters<typeof coveringFill>[0]
  ): Placeable {
    const title = name.replace(/\.[^.]+$/, '')
    return {
      width,
      height,
      create: (parentId, at) => {
        const look = { name: title, fills: [coveringFill(media())] }
        const box = { ...at, width, height }
        return ctx.graph.createNode('RECTANGLE', parentId, { ...look, ...box }).id
      }
    }
  }

  /** `name` is a dropped file's; pasted markup is named as Figma names it. */
  const svgLayers = (drawing: SVGDrawing, name?: string, transparent = false): Placeable => ({
    width: drawing.width,
    height: drawing.height,
    fonts: drawing.fonts,
    create: (parentId, at) => drawing.addTo(ctx.graph, { parentId, name, transparent, ...at })?.id
  })

  const videoLayer = (video: PreparedVideo): Placeable =>
    pictureLayer(video, () => ({
      videoHash: store(video.bytes),
      imageHash: store(video.poster)
    }))

  /** Reads a dropped file; null when it is of no kind Kalka places, or cannot be read as it. */
  async function readFile(file: File): Promise<Placeable | null> {
    if (isSVG(file)) {
      const drawing = SVGDrawing.read(await file.text())
      return drawing && svgLayers(drawing, file.name.replace(/\.svg$/i, '') || undefined)
    }
    if (!isPicture(file)) return null
    const bytes = new Uint8Array(await file.arrayBuffer())
    const size = await placedImageSize(ctx.getCk(), bytes)
    return size && pictureLayer({ name: file.name, ...size }, () => ({ imageHash: store(bytes) }))
  }

  /** Loads the fonts of what is about to be placed; text in one that fails is still placed. */
  async function loadFonts(items: readonly Placeable[]) {
    const fonts = items.flatMap((item) => item.fonts ?? [])
    await Promise.all(
      fonts.map(({ family, style, characters }) =>
        ctx.loadFont(family, style, { characters }).catch(() => null)
      )
    )
  }

  /** Creates layers left to right from `at`; all of them, or none when one fails. */
  function createRow(items: readonly Placeable[], parentId: string, at: Vector): string[] {
    const created: string[] = []
    let { x } = at
    try {
      for (const { width, create } of items) {
        const id = create(parentId, { x, y: at.y })
        if (id) created.push(id)
        x += width + FILE_GAP
      }
    } catch (error) {
      for (const id of created.reverse()) ctx.graph.deleteNode(id)
      throw error
    }
    return created
  }

  /** Whether a layer places what is in it itself, or would cut off a part of `box`. */
  function disturbs(parentId: string, box: Rect): boolean {
    const parent = ctx.graph.getNode(parentId)
    if (!parent || parent.type === 'CANVAS') return false
    const room = ctx.graph.getAbsoluteBounds(parentId)
    const holds =
      box.x >= room.x &&
      box.y >= room.y &&
      box.x + box.width <= room.x + room.width &&
      box.y + box.height <= room.y + room.height
    return parent.layoutMode !== 'NONE' || !holds
  }

  /**
   * Places things in a row centered on a canvas point, as one undo step, and selects them. With
   * `inView` they stay there, whole: a selected layer they do not fit in does not take them.
   */
  function place(
    items: readonly Placeable[],
    point: Vector,
    { label, inView = false }: { label: string; inView?: boolean }
  ): boolean {
    if (items.length === 0) return false
    const selectedBefore = new Set(ctx.state.selectedIds)
    const width = sumBy(items, (item) => item.width) + FILE_GAP * (items.length - 1)
    const height = Math.max(...items.map((item) => item.height))
    const target = resolvePasteTarget(ctx)
    const box = { x: point.x - width / 2, y: point.y - height / 2, width, height }
    const parentId = inView && disturbs(target, box) ? ctx.state.currentPageId : target
    const parent = ctx.graph.getNode(parentId)
    const toParent = parent && Matrix.invert(getWorldMatrix(parent, ctx.graph))
    const center = toParent ? Matrix.mapPoint(toParent, point) : point

    const corner = { x: center.x - width / 2, y: center.y - height / 2 }
    const created = createRow(items, parentId, corner)
    const drewSomething = created.length > 0
    if (drewSomething) {
      computeAllLayouts(ctx.graph, ctx.state.currentPageId)
      ctx.setSelectedIds(new Set(created))
      recordPaste(ctx, { label, created, selectedBefore })
      ctx.requestRender()
    }
    return drewSomething
  }

  /**
   * Places image and SVG files around a canvas point; files of other kinds are left out. False
   * when there was nothing to place. `label` says in the history where they came from, and
   * `inView` is as {@link place} takes it.
   */
  async function placeFiles(
    files: File[],
    x: number,
    y: number,
    { label = 'Place files', inView }: { label?: string; inView?: boolean } = {}
  ): Promise<boolean> {
    // All are read before the first is placed, so a file that fails leaves the document as it was.
    const items = compact(await Promise.all(files.map(readFile)))
    await loadFonts(items)
    return place(items, { x, y }, { label, inView })
  }

  return {
    storeImage: store,
    /** Keeps an image in the document and returns the paint that covers a layer with it. */
    coveringImage: (bytes: Uint8Array): Fill => coveringFill({ imageHash: store(bytes) }),
    placeFiles,
    placeImageFiles: (files: File[], x: number, y: number) =>
      placeFiles(files.filter(isPicture), x, y),

    /** Places videos the browser read, side by side around a canvas point, as dropped images are. */
    placeVideos: (videos: PreparedVideo[], x: number, y: number): boolean =>
      place(videos.map(videoLayer), { x, y }, { label: 'Place video' }),

    /**
     * Adds the drawing that `markup` holds as SVG; false when it holds none. One made for the
     * person takes the name of what was asked, says in the history where it came from, and can
     * lie on the design without the white frame Figma puts behind pasted markup.
     */
    pasteSVG: async (
      markup: string,
      x: number,
      y: number,
      {
        name,
        label = 'Paste SVG',
        transparent,
        inView
      }: { name?: string; label?: string; transparent?: boolean; inView?: boolean } = {}
    ): Promise<boolean> => {
      const drawing = isSVGMarkup(markup) ? SVGDrawing.read(markup) : null
      if (!drawing) return false
      const items = [svgLayers(drawing, name, transparent)]
      await loadFonts(items)
      return place(items, { x, y }, { label, inView })
    }
  }
}
