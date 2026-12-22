import { compact } from 'es-toolkit/array'
import { sumBy } from 'es-toolkit/math'

import type { Fill } from '@kalka/scene-graph'
import { getWorldMatrix } from '@kalka/scene-graph/coordinate'
import Matrix from '@kalka/scene-graph/matrix'
import type { Size, Vector } from '@kalka/scene-graph/primitives'

import { TRANSPARENT } from '#core/constants'
import { resolvePasteTarget } from '#core/editor/clipboard/paste/target'
import type { EditorContext } from '#core/editor/types'
import { computeImageHash } from '#core/figma-api'
import {
  createSVGNodesFromImport,
  isSVGMarkup,
  prepareSVGImport,
  svgImportFonts,
  type SVGImportData
} from '#core/io/formats/svg'
import { computeAllLayouts } from '#core/layout'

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
  fonts?: ReturnType<typeof svgImportFonts>
  /** Creates its layer and returns that layer's id, or nothing when there is nothing to draw. */
  create: (parentId: string, at: Vector) => string | undefined
}

type RecordCreated = (created: string[], previousSelection: Set<string>, label: string) => void

const isPicture = ({ type }: File) => PICTURE_TYPES.has(type)

/** Some drag sources leave the type out, so the name tells. */
const isSVG = ({ name, type }: File) =>
  type === 'image/svg+xml' || (!type && name.toLowerCase().endsWith('.svg'))

export function createClipboardAssetActions(ctx: EditorContext, recordCreated: RecordCreated) {
  function storeImage(bytes: Uint8Array): string {
    const hash = computeImageHash(bytes)
    ctx.graph.images.set(hash, bytes)
    return hash
  }

  /** A rectangle the size of a picture, named after its file and filled with it. */
  function pictureLayer(
    { name, width, height }: Pick<PreparedVideo, 'name' | keyof Size>,
    paint: () => Pick<Fill, 'type' | 'imageHash' | 'videoHash'>
  ): Placeable {
    const create: Placeable['create'] = (parentId, at) => {
      const fill: Fill = {
        ...paint(),
        imageScaleMode: 'FILL',
        color: TRANSPARENT,
        opacity: 1,
        visible: true
      }
      const box = { ...at, width, height }
      return ctx.graph.createNode('RECTANGLE', parentId, {
        name: name.replace(/\.[^.]+$/, ''),
        ...box,
        fills: [fill]
      }).id
    }
    return { width, height, create }
  }

  /** `name` is a dropped file's; pasted markup is named as Figma names it. */
  function svgLayers(data: SVGImportData, name?: string): Placeable {
    return {
      width: data.width,
      height: data.height,
      fonts: svgImportFonts(data),
      create: (parentId, at) =>
        createSVGNodesFromImport(ctx.graph, parentId, data, { name, ...at })?.id
    }
  }

  const videoLayer = (video: PreparedVideo): Placeable =>
    pictureLayer(video, () => ({
      type: 'VIDEO',
      videoHash: storeImage(video.bytes),
      imageHash: storeImage(video.poster)
    }))

  /** Reads a dropped file; null when it is of no kind Kalka places, or cannot be read as it. */
  async function readFile(file: File): Promise<Placeable | null> {
    if (isSVG(file)) {
      const data = prepareSVGImport(await file.text())
      return data && svgLayers(data, file.name.replace(/\.svg$/i, '') || undefined)
    }
    if (!isPicture(file)) return null
    const bytes = new Uint8Array(await file.arrayBuffer())
    const size = await placedImageSize(ctx.getCk(), bytes)
    return (
      size &&
      pictureLayer({ name: file.name, ...size }, () => ({
        type: 'IMAGE',
        imageHash: storeImage(bytes)
      }))
    )
  }

  /** Loads the fonts of what is about to be placed; text in one that fails is still placed. */
  async function loadFonts(items: readonly Placeable[]) {
    const fonts = items.flatMap((item) => item.fonts ?? [])
    await Promise.all(
      fonts.map(({ family, style, characters }) =>
        ctx.loadFont(family, style, characters).catch(() => null)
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

  /** Places things in a row centered on a canvas point, as one undo step, and selects them. */
  function place(items: readonly Placeable[], point: Vector, label: string): boolean {
    if (items.length === 0) return false
    const previousSelection = new Set(ctx.state.selectedIds)
    const parentId = resolvePasteTarget(ctx)
    const parent = ctx.graph.getNode(parentId)
    const toParent = parent && Matrix.invert(getWorldMatrix(parent, ctx.graph))
    const center = toParent ? Matrix.mapPoint(toParent, point) : point
    const width = sumBy(items, (item) => item.width) + FILE_GAP * (items.length - 1)
    const height = Math.max(...items.map((item) => item.height))

    const corner = { x: center.x - width / 2, y: center.y - height / 2 }
    const created = createRow(items, parentId, corner)
    if (created.length === 0) return false
    computeAllLayouts(ctx.graph, ctx.state.currentPageId)
    ctx.setSelectedIds(new Set(created))
    recordCreated(created, previousSelection, label)
    ctx.requestRender()
    return true
  }

  /** Places image and SVG files around a canvas point; files of other kinds are left out. */
  async function placeFiles(files: File[], x: number, y: number): Promise<void> {
    // All are read before the first is placed, so a file that fails leaves the document as it was.
    const items = compact(await Promise.all(files.map(readFile)))
    await loadFonts(items)
    place(items, { x, y }, 'Place files')
  }

  return {
    storeImage,
    placeFiles,
    placeImageFiles: (files: File[], x: number, y: number) =>
      placeFiles(files.filter(isPicture), x, y),

    /** Places videos the browser read, side by side around a canvas point, as dropped images are. */
    placeVideos: (videos: PreparedVideo[], x: number, y: number): boolean =>
      place(videos.map(videoLayer), { x, y }, 'Place video'),

    /** Pastes SVG markup as layers, as Figma does; false when the text is not SVG. */
    pasteSVG: async (markup: string, x: number, y: number): Promise<boolean> => {
      const data = isSVGMarkup(markup) ? prepareSVGImport(markup) : null
      if (!data) return false
      const items = [svgLayers(data)]
      await loadFonts(items)
      return place(items, { x, y }, 'Paste SVG')
    }
  }
}
