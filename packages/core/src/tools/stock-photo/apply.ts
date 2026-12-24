import { WHITE } from '@kalka/scene-graph/constants'

import type { FigmaAPI, FigmaNodeProxy } from '#core/figma-api'
import { messageOf } from '#core/tools/layers'
import { solidPaint } from '#core/tools/paint'

import type { PhotoOrientation, StockPhotoProvider, StockPhotoResult } from './providers'

export interface PhotoRequest {
  /** The layer to fill. */
  id: string
  query: string
  /** Which result to take, so several layers can share a search without sharing a photo. */
  index?: number
  orientation?: PhotoOrientation
}

export interface PhotoResult {
  id: string
  photo?: Omit<StockPhotoResult, 'url'> & { provider: string }
  error?: string
}

/** How many results a search asks for past the one wanted, and at most. */
const SPARE_RESULTS = 3
const MOST_RESULTS = 15

/** Layers with an area a photo can fill. */
const FILLABLE = new Set<FigmaNodeProxy['type']>([
  'BOOLEAN_OPERATION',
  'COMPONENT',
  'ELLIPSE',
  'FRAME',
  'INSTANCE',
  'POLYGON',
  'RECTANGLE',
  'ROUNDED_RECTANGLE',
  'SLOT',
  'STAR',
  'VECTOR'
])

/** Why a photo does not belong in `layer`, or null when it does. */
function objectionTo(layer: FigmaNodeProxy): string | null {
  const { type, name } = layer
  if (!FILLABLE.has(type)) return `"${name}" (${type}) is not a suitable stock photo target`
  if (type === 'VECTOR' && !layer.vectorNetwork.regions?.length) {
    return `"${name}" has no closed vector regions — use closed area geometry`
  }
  // The shapes a boolean operation combines are its outline, not content a photo would cover.
  if (type !== 'BOOLEAN_OPERATION' && layer.children.length > 0) {
    return `"${name}" has children — use a leaf image placeholder`
  }
  return null
}

async function download(url: string): Promise<Uint8Array> {
  const response = await fetch(url).catch((error: unknown) => {
    throw new Error(`Download: ${messageOf(error)}`)
  })
  if (!response.ok) throw new Error(`Download ${response.status}`)
  return new Uint8Array(await response.arrayBuffer())
}

/** Finds a photo for one layer and fills the layer with it. */
async function fillWithPhoto(
  figma: FigmaAPI,
  provider: StockPhotoProvider,
  { id, query, index = 0, orientation = 'landscape' }: PhotoRequest
): Promise<PhotoResult['photo']> {
  const layer = figma.getNodeById(id)
  if (!layer) throw new Error('Not found')
  const objection = objectionTo(layer)
  if (objection) throw new Error(objection)

  const found = await provider.search(query, {
    perPage: Math.min(index + SPARE_RESULTS, MOST_RESULTS),
    orientation,
    targetDim: Math.max(layer.width, layer.height)
  })
  const chosen = found.at(Math.min(index, found.length - 1))
  if (!chosen) throw new Error(`No photos for "${query}"`)

  const { url, ...credits } = chosen
  const { hash } = figma.createImage(await download(url))
  layer.fills = [{ ...solidPaint(WHITE), type: 'IMAGE', imageHash: hash, imageScaleMode: 'FILL' }]
  return { ...credits, provider: provider.name }
}

/** One request of a call; the others go on when it fails, so its error is part of the result. */
export const applyPhoto = (
  figma: FigmaAPI,
  provider: StockPhotoProvider,
  request: PhotoRequest
): Promise<PhotoResult> =>
  fillWithPhoto(figma, provider, request).then(
    (photo) => ({ id: request.id, photo }),
    (reason: unknown) => ({ id: request.id, error: messageOf(reason) })
  )
