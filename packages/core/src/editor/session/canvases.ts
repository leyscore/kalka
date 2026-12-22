import type { CanvasKit } from 'canvaskit-wasm'

import type { SceneNode } from '@kalka/scene-graph'

import type { SkiaRenderer } from '#core/canvas/renderer'
import { installTextMeasurer } from '#core/layout'
import { TextEditor } from '#core/text/editor'

type MeasureText = (
  renderer: SkiaRenderer,
  node: SceneNode,
  maxWidth?: number
) => ReturnType<SkiaRenderer['measureTextNode']>

/**
 * The canvases an editor is shown on. The last one to be ready is the current one, whose fonts
 * measure the document's text; when it goes, one that is left takes its place.
 */
export function createCanvases(measureText: MeasureText) {
  const renderers = new Set<SkiaRenderer>()
  let canvasKit: CanvasKit | null = null
  let current: SkiaRenderer | null = null
  let textEditor: TextEditor | null = null
  let uninstallMeasurer: (() => void) | undefined

  function stopMeasuring() {
    uninstallMeasurer?.()
    uninstallMeasurer = undefined
  }

  return {
    all: (): ReadonlySet<SkiaRenderer> => renderers,
    canvasKit: () => canvasKit,
    current: () => current,
    /** Edits text on the canvas, from the first canvas on. */
    textEditor: () => textEditor,

    add: (kit: CanvasKit, renderer: SkiaRenderer) => {
      canvasKit = kit
      current = renderer
      renderers.add(renderer)
      textEditor ??= new TextEditor()
      stopMeasuring()
      // Tests draw with doubles that measure nothing.
      if (typeof renderer.measureTextNode !== 'function') return
      uninstallMeasurer = installTextMeasurer((node, maxWidth) =>
        measureText(renderer, node, maxWidth)
      )
    },

    remove: (renderer: SkiaRenderer) => {
      renderers.delete(renderer)
      if (current === renderer) current = renderers.values().next().value ?? null
      if (renderers.size === 0) stopMeasuring()
    },

    stopMeasuring
  }
}
