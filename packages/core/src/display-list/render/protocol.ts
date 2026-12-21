import type { DisplayFontFile } from '#core/display-list/resources'
import type { DisplayList } from '#core/display-list/types'

/** What the page asks of the worker that replays display lists. */
export type DisplayRenderRequest =
  /**
   * Where the CanvasKit binary is served; sent first. Lists are drawn on the GPU unless `gpu` is
   * false, and on the CPU where the worker has no WebGL.
   */
  | { type: 'init'; wasmURL: string; gpu?: boolean }
  | { type: 'font'; file: DisplayFontFile }
  /** An image's bytes under the address lists name it by, for one that is not inlined there. */
  | { type: 'image'; source: string; bytes: Uint8Array }
  /** A list the worker keeps under `key` until told to forget it. */
  | { type: 'list'; key: string; list: DisplayList }
  | { type: 'forget'; key: string }
  | { type: 'forgetImages'; sources: string[] }
  | {
      type: 'draw'
      id: number
      key: string
      /** Device pixels per CSS pixel. */
      scale: number
      textDilation: number
    }

/** A drawn list: its bitmap, or null with what the worker lacked to draw it as the browser did. */
export interface DisplayRenderResponse {
  type: 'drawn'
  id: number
  bitmap: ImageBitmap | null
  missing: string[]
}

/** Pixels a drawn list holds at most; a larger one is not drawn. */
export const DISPLAY_RENDER_MAX_PIXELS = 16_777_216
