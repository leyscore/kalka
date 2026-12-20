import CanvasKitInit, { type Canvas, type CanvasKit } from 'canvaskit-wasm'

import { drawDisplayList } from '#core/display-list/player'
import type { DrawnDisplayList } from '#core/display-list/render/client'
import { GpuTarget } from '#core/display-list/render/gpu'
import {
  DISPLAY_RENDER_MAX_PIXELS,
  type DisplayRenderRequest,
  type DisplayRenderResponse
} from '#core/display-list/render/protocol'
import { DisplayResources } from '#core/display-list/resources'
import type { DisplayList } from '#core/display-list/types'

let kit: Promise<{
  ck: CanvasKit
  resources: DisplayResources
  gpu: GpuTarget | null
}> | null = null
const lists = new Map<string, DisplayList>()

/** Fetches the images a list names that are inlined in their address, the only ones a worker reaches. */
async function loadImages(list: DisplayList, resources: DisplayResources): Promise<void> {
  for (const source of list.images) {
    if (resources.hasImage(source) || !source.startsWith('data:')) continue
    try {
      const bytes = new Uint8Array(await (await fetch(source)).arrayBuffer())
      resources.addImage(source, bytes)
    } catch (error) {
      // Reported as missing when the list is drawn.
      console.warn('[display-list] An image could not be read.', error)
    }
  }
}

/** Copies what a CPU surface drew into a bitmap, through CanvasKit's own memory. */
async function readBack(
  ck: CanvasKit,
  canvas: Canvas,
  width: number,
  height: number
): Promise<DrawnDisplayList> {
  // The pixels are read straight into CanvasKit's memory and handed to the bitmap from there:
  // read into a new buffer, each picture left megabytes of garbage in the worker, which held
  // hundreds of megabytes while pictures were drawn.
  const pixels = ck.Malloc(Uint8Array, width * height * 4)
  try {
    const read = canvas.readPixels(
      0,
      0,
      {
        width,
        height,
        colorType: ck.ColorType.RGBA_8888,
        alphaType: ck.AlphaType.Unpremul,
        colorSpace: ck.ColorSpace.SRGB
      },
      pixels,
      width * 4
    )
    if (!(read instanceof Uint8Array)) return { bitmap: null, missing: ['pixels'] }
    // CanvasKit's memory is an ordinary buffer: a view of it is handed over without a copy.
    const rgba =
      read.buffer instanceof ArrayBuffer
        ? new Uint8ClampedArray(read.buffer, read.byteOffset, read.byteLength)
        : new Uint8ClampedArray(read)
    return { bitmap: await createImageBitmap(new ImageData(rgba, width, height)), missing: [] }
  } finally {
    ck.Free(pixels)
  }
}

async function draw(
  request: Extract<DisplayRenderRequest, { type: 'draw' }>
): Promise<DrawnDisplayList> {
  const list = lists.get(request.key)
  if (!kit || !list) return { bitmap: null, missing: ['list'] }
  const { ck, resources, gpu } = await kit
  const width = Math.max(1, Math.round(list.width * request.scale))
  const height = Math.max(1, Math.round(list.height * request.scale))
  if (width * height > DISPLAY_RENDER_MAX_PIXELS) return { bitmap: null, missing: ['size'] }
  // On the GPU when the worker has WebGL; on the CPU when it has none, lost it, or the picture
  // is larger than it draws.
  const onGpu = gpu?.usable ? gpu.surface(width, height) : null
  const surface = onGpu ?? ck.MakeSurface(width, height)
  if (!surface) return { bitmap: null, missing: ['surface'] }
  try {
    await loadImages(list, resources)
    const canvas = surface.getCanvas()
    canvas.clear(ck.TRANSPARENT)
    canvas.scale(request.scale, request.scale)
    const { missing } = drawDisplayList(ck, canvas, list, resources, {
      snapScale: request.scale,
      textDilation: request.textDilation
    })
    if (missing.length > 0) return { bitmap: null, missing }
    if (!onGpu || !gpu) return await readBack(ck, canvas, width, height)
    const bitmap = gpu.take(onGpu)
    return bitmap ? { bitmap, missing: [] } : { bitmap: null, missing: ['gpu'] }
  } finally {
    surface.delete()
    // Inlined fallback images have no entry in the page's cache. The list owns their bytes.
    for (const source of list.images) if (source.startsWith('data:')) resources.forgetImage(source)
  }
}

/** Requests are handled one after another, so a list or a font sent before a draw is there for it. */
let queue: Promise<void> = Promise.resolve()

async function handle(request: DisplayRenderRequest): Promise<void> {
  switch (request.type) {
    case 'init': {
      const { wasmURL, gpu } = request
      kit ??= CanvasKitInit({ locateFile: () => wasmURL }).then((ck) => ({
        ck,
        resources: new DisplayResources(ck),
        gpu: gpu === false ? null : GpuTarget.start(ck)
      }))
      break
    }
    case 'font':
      if (kit) (await kit).resources.addFont(request.file)
      break
    case 'image':
      if (kit) (await kit).resources.addImage(request.source, request.bytes)
      break
    case 'forgetImages':
      if (kit) {
        const { resources } = await kit
        for (const source of request.sources) resources.forgetImage(source)
      }
      break
    case 'list':
      lists.set(request.key, request.list)
      break
    case 'forget':
      lists.delete(request.key)
      break
    case 'draw': {
      const drawn = await draw(request).catch(() => ({ bitmap: null, missing: ['error'] }))
      const response: DisplayRenderResponse = { type: 'drawn', id: request.id, ...drawn }
      self.postMessage(response, { transfer: drawn.bitmap ? [drawn.bitmap] : [] })
      break
    }
  }
}

self.onmessage = (event: MessageEvent<DisplayRenderRequest>) => {
  queue = queue.then(() => handle(event.data)).catch(() => undefined)
}
