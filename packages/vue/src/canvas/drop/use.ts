import { useEventListener } from '@vueuse/core'
import { shallowRef, type Ref } from 'vue'

import type { Editor } from '@kalka/core/editor'
import { drawnLayers } from '@kalka/scene-graph'
import { getAbsolutePosition } from '@kalka/scene-graph/coordinate'
import type { Vector } from '@kalka/scene-graph/primitives'

import { cycleSafeTarget, findMoveDropTarget } from '#vue/shared/input/drop-target'
import { getPointerCoords } from '#vue/shared/input/geometry'

import { isVideoFile, placeCanvasFiles } from './video'

const PICTURE_TYPE = /^image\/(png|jpeg|webp|gif|avif)$/
const COMPONENT_MIME = 'application/x-kalka-component'
/** A library asset dragged from the assets panel, not yet in the document. */
export const LIBRARY_ASSET_MIME = 'application/x-kalka-library-asset'

export interface CanvasDropOptions {
  /**
   * Brings a dragged library asset into the document and returns the component to instance, or
   * null; without it library assets do not drop.
   */
  resolveLibraryAsset?: (asset: string) => Promise<string | null>
  /** What the app itself places, by the type a drag of it carries. */
  placers?: Readonly<Record<string, (payload: string, point: Vector) => Promise<unknown>>>
}

/** Places an instance of the component centred on a canvas point, in the frame there that can hold it. */
function placeComponent(editor: Editor, componentId: string, { x, y }: Vector): string | null {
  const component = editor.graph.getNode(componentId)
  if (component?.type !== 'COMPONENT') return null
  // Never inside the component itself: Figma goes up to the nearest frame that can hold it.
  const under = findMoveDropTarget(x, y, editor, new Set([componentId]))
  const frame = cycleSafeTarget(under, [componentId], editor)
  const origin = frame ? getAbsolutePosition(frame, drawnLayers(editor.graph)) : { x: 0, y: 0 }
  const id = editor.createInstanceFromComponent(
    componentId,
    x - origin.x - component.width / 2,
    y - origin.y - component.height / 2,
    frame?.id ?? editor.state.currentPageId
  )
  editor.requestRender()
  return id
}

/** Brings a dropped library asset into the document, then places an instance of it where it fell. */
export async function dropLibraryAsset(
  editor: Editor,
  asset: string,
  point: Vector,
  resolve: (asset: string) => Promise<string | null>
): Promise<string | null> {
  const componentId = await resolve(asset)
  return componentId ? placeComponent(editor, componentId, point) : null
}

/** Components, library assets, images and videos dropped on the canvas land under the pointer. */
export function useCanvasDrop(
  canvasRef: Readonly<Ref<HTMLCanvasElement | null>>,
  editor: Editor,
  onActivate?: () => void,
  { resolveLibraryAsset, placers = {} }: CanvasDropOptions = {}
) {
  const isDraggingOver = shallowRef(false)
  const accepted = [COMPONENT_MIME, 'Files', ...Object.keys(placers)]
  if (resolveLibraryAsset) accepted.push(LIBRARY_ASSET_MIME)

  /** Takes what a drag holds, unless the document is open to view only. */
  function accept(event: DragEvent): boolean {
    const held = event.dataTransfer?.types ?? []
    if (editor.state.viewOnly || !accepted.some((type) => held.includes(type))) return false
    event.preventDefault()
    isDraggingOver.value = true
    return true
  }

  async function place(data: DataTransfer, point: Vector): Promise<unknown> {
    const componentId = data.getData(COMPONENT_MIME)
    if (componentId) return placeComponent(editor, componentId, point)
    const asset = data.getData(LIBRARY_ASSET_MIME)
    if (asset && resolveLibraryAsset)
      return dropLibraryAsset(editor, asset, point, resolveLibraryAsset)
    for (const [type, placeOwn] of Object.entries(placers)) {
      const payload = data.getData(type)
      if (payload) return placeOwn(payload, point)
    }
    const files = filterCanvasFiles(data.files)
    return files.length > 0 ? placeCanvasFiles(editor, files, point.x, point.y) : null
  }

  useEventListener(canvasRef, 'dragenter', (event) => {
    if (accept(event)) onActivate?.()
  })
  useEventListener(canvasRef, 'dragover', (event) => {
    if (accept(event) && event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
  })
  useEventListener(canvasRef, 'dragleave', () => {
    isDraggingOver.value = false
  })
  useEventListener(canvasRef, 'drop', (event) => {
    onActivate?.()
    // The browser would open what is dropped instead of the app.
    event.preventDefault()
    isDraggingOver.value = false
    if (!event.dataTransfer || editor.state.viewOnly) return
    const { cx, cy } = getPointerCoords(event, canvasRef.value, editor)
    place(event.dataTransfer, { x: cx, y: cy }).catch((error: unknown) => {
      console.error('Failed to place what was dropped on the canvas', error)
    })
  })

  return { isDraggingOver }
}

function isPicture({ type }: File): boolean {
  return PICTURE_TYPE.test(type)
}

/** Some systems hand over an SVG file without a type. */
function isSVG({ type, name }: File): boolean {
  return type ? type === 'image/svg+xml' : /\.svg$/i.test(name)
}

export function filterCanvasFiles(files: ArrayLike<File> | Iterable<File> | null): File[] {
  return Array.from(files ?? []).filter(
    (file) => isPicture(file) || isSVG(file) || isVideoFile(file)
  )
}

/** The images and videos a paste carries, which `placeCanvasFiles` places. */
export function extractImageFilesFromClipboard({ clipboardData }: ClipboardEvent): File[] {
  return Array.from(clipboardData?.files ?? []).filter(
    (file) => isPicture(file) || isVideoFile(file)
  )
}
