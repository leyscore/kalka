import { isPlainObject } from 'es-toolkit'

import { reviewedFrameOf } from '@kalka/scene-graph'

import type { FigmaAPI } from '#core/figma-api'
import { layerOutline, lintFindings } from '#core/tools/html/screenshot'
import type { ToolDef } from '#core/tools/schema'
import { exportImage } from '#core/tools/vector/export'

/**
 * The longest base64 a picture beside a write may be. MCP clients refuse larger results, and the
 * write itself must never be reported as failed because its picture is heavy.
 */
const MAX_PICTURE_LENGTH = 700_000

/** Whether a call is a write that ends the screen, so its result also shows the screen. */
export function finishesScreen(
  def: Pick<ToolDef, 'name'>,
  args: Record<string, unknown>,
  result: unknown
): boolean {
  return (
    def.name === 'write_html' &&
    args.done === true &&
    isPlainObject(result) &&
    Array.isArray(result.layers)
  )
}

function writtenLayer(result: Record<string, unknown>): string | null {
  const first: unknown = Array.isArray(result.layers) ? result.layers[0] : null
  return isPlainObject(first) && typeof first.id === 'string' ? first.id : null
}

async function pictureOf(figma: FigmaAPI, id: string): Promise<Record<string, unknown>> {
  for (const format of ['PNG', 'JPG']) {
    const image = await exportImage.execute(figma, { ids: [id], format })
    if (!isPlainObject(image) || typeof image.base64 !== 'string')
      return { picture: isPlainObject(image) ? image.error : 'No picture could be drawn' }
    if (image.base64.length <= MAX_PICTURE_LENGTH) return image
  }
  return { picture: 'Too large to show here: call get_screenshot with a smaller maxEdge' }
}

/** What a finished write shows, and the screen it shows. */
export interface FinishedScreen {
  /** The artboard the write belongs to. */
  id: string
  /** Whether `result` carries the picture; without one the screen is still to be looked at. */
  pictured: boolean
  result: Record<string, unknown>
}

/**
 * Adds to a finished write what `get_screenshot` would return for its screen: the picture, the
 * lint and the outline of the layers. Hosts call it once the write is laid out and recorded, so
 * the picture shows the fonts and sizes the person sees. A picture that fails is said in
 * `picture`, never as an error: the layers are written.
 */
export async function showFinishedScreen(
  figma: FigmaAPI,
  result: unknown
): Promise<FinishedScreen | null> {
  if (!isPlainObject(result)) return null
  const written = writtenLayer(result)
  const id = written && reviewedFrameOf(figma.graph, written)
  if (!id) return null
  let picture: Record<string, unknown>
  try {
    picture = await pictureOf(figma, id)
  } catch (error) {
    picture = { picture: error instanceof Error ? error.message : String(error) }
  }
  return {
    id,
    pictured: 'base64' in picture,
    result: {
      ...result,
      ...picture,
      ...lintFindings(figma, [id]),
      ...layerOutline(figma.graph, [id])
    }
  }
}
