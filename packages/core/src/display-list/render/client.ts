import type {
  DisplayRenderRequest,
  DisplayRenderResponse
} from '#core/display-list/render/protocol'
import type { DisplayFontFile } from '#core/display-list/resources'
import type { DisplayList } from '#core/display-list/types'

/** Posts a request to the worker; nothing is handed over with it. */
function send(worker: Worker, request: DisplayRenderRequest): void {
  worker.postMessage(request, [])
}

/** Lists the worker keeps at most; the ones drawn longest ago are forgotten first. */
const KEPT_LISTS = 2000

export interface DisplayListRendererOptions {
  /** Where the CanvasKit binary is served. */
  wasmURL: string
  /** Device pixels dark glyphs are thickened by, as the platform's browser thickens them. */
  textDilation?: number
  /** Makes the worker; the one bundled with this module when absent. */
  createWorker?: () => Worker
}

/** A drawn list, or what the renderer lacked to draw it as the browser did. */
export interface DrawnDisplayList {
  bitmap: ImageBitmap | null
  missing: string[]
}

/**
 * Replays display lists off the page's thread: a worker holds CanvasKit, the font files and the
 * lists, and answers each draw with a bitmap. A list is sent once, under a key that names what
 * it draws; the worker starts on the first use.
 */
export class DisplayListRenderer {
  private worker: Worker | null = null
  private nextId = 1
  private readonly waiting = new Map<number, (drawn: DrawnDisplayList) => void>()
  /** Keys the worker holds a list for, the one drawn longest ago first. */
  private readonly sent = new Set<string>()
  private readonly fonts: DisplayFontFile[] = []
  private readonly sentFonts = new WeakSet<object>()
  /** Images the worker was given, by the address lists name them by. */
  private readonly images = new Set<string>()
  private destroyed = false

  constructor(private readonly options: DisplayListRendererOptions) {}

  /** Gives the worker a font file to draw text with; the same buffer is sent once. */
  addFont(file: DisplayFontFile): void {
    if (this.sentFonts.has(file.data)) return
    this.sentFonts.add(file.data)
    this.fonts.push(file)
    if (this.worker) send(this.worker, { type: 'font', file })
  }

  /** Whether the worker holds the image lists name `source`. */
  hasImage(source: string): boolean {
    return this.images.has(source)
  }

  /**
   * Gives the worker an image a list names by an address it cannot read itself; sent once. An
   * image inlined in its address needs none.
   */
  addImage(source: string, bytes: Uint8Array): void {
    const worker = this.start()
    if (!worker || this.images.has(source)) return
    this.images.add(source)
    send(worker, { type: 'image', source, bytes })
  }

  /**
   * Draws the list kept under `key` at `scale` device pixels per CSS pixel. The bitmap is null
   * when the worker lacks a font or an image the list names, or cannot draw at that size.
   */
  draw(key: string, list: DisplayList, scale: number): Promise<DrawnDisplayList> {
    const worker = this.start()
    if (!worker) return Promise.resolve({ bitmap: null, missing: ['worker'] })
    if (this.sent.has(key)) this.sent.delete(key)
    else send(worker, { type: 'list', key, list })
    this.sent.add(key)
    for (const oldest of this.sent) {
      if (this.sent.size <= KEPT_LISTS) break
      this.sent.delete(oldest)
      send(worker, { type: 'forget', key: oldest })
    }
    const id = this.nextId++
    return new Promise((resolve) => {
      this.waiting.set(id, resolve)
      send(worker, {
        type: 'draw',
        id,
        key,
        scale,
        textDilation: this.options.textDilation ?? 0
      })
    })
  }

  destroy(): void {
    this.destroyed = true
    this.worker?.terminate()
    this.worker = null
    for (const resolve of this.waiting.values()) resolve({ bitmap: null, missing: ['worker'] })
    this.waiting.clear()
  }

  private start(): Worker | null {
    if (this.worker || this.destroyed) return this.worker
    if (typeof Worker === 'undefined') return null
    const worker =
      this.options.createWorker?.() ??
      new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    worker.addEventListener('message', (event: MessageEvent<DisplayRenderResponse>) => {
      const resolve = this.waiting.get(event.data.id)
      this.waiting.delete(event.data.id)
      resolve?.({ bitmap: event.data.bitmap, missing: event.data.missing })
    })
    worker.addEventListener('error', () => {
      // A worker that failed answers nothing more: those waiting fall back to other pictures.
      for (const resolve of this.waiting.values()) resolve({ bitmap: null, missing: ['worker'] })
      this.waiting.clear()
    })
    send(worker, {
      type: 'init',
      wasmURL: this.options.wasmURL
    })
    for (const file of this.fonts) {
      send(worker, { type: 'font', file })
    }
    this.worker = worker
    return worker
  }
}
