import { getAxisAlignedWorldBounds } from '@kalka/scene-graph/coordinate'
import { computeBounds } from '@kalka/scene-graph/geometry'
import type { Vector } from '@kalka/scene-graph/primitives'

import type { EditorStore } from '@/app/editor/active-store'
import { notificationMessages } from '@/app/i18n/notifications'
import { toast } from '@/app/shell/ui'

import { pasteClipboardHTML } from './paste'
import { readClipboardHTML } from './read'
import { executeClipboardCommand } from './system'

/** Gives the copied layers to `paste`, and tells the person when there are none to paste. */
async function withCopiedLayers(paste: (html: string) => Promise<void>): Promise<void> {
  try {
    const html = await readClipboardHTML()
    if (html) await paste(html)
    else toast.error(notificationMessages.get().clipboardMissingDesignData)
  } catch (error) {
    console.warn('[Clipboard] Could not paste on the selection:', error)
    toast.error(notificationMessages.get().clipboardAccessBlocked)
  }
}

/** Figma's Paste to replace: the copied layers take the place of the selected ones. */
export function pasteClipboardToReplace(store: EditorStore): Promise<void> {
  return withCopiedLayers((html) =>
    pasteClipboardHTML(store, html, undefined, { replaceSelection: true })
  )
}

/** The middle of the selected layers on the page, if any is. */
export function selectionCenter({ selectedNodes, graph }: EditorStore): Vector | undefined {
  if (selectedNodes.value.length === 0) return undefined
  const { x, y, width, height } = computeBounds(
    selectedNodes.value.map((layer) => getAxisAlignedWorldBounds(layer, graph))
  )
  return { x: x + width / 2, y: y + height / 2 }
}

/**
 * Figma's Paste over selection (⇧⌘V): the copied layers land centred on the selected ones, rather
 * than where they were copied from. With nothing selected it is a plain paste.
 */
export async function pasteOverSelection(store: EditorStore): Promise<void> {
  const center = selectionCenter(store)
  if (center) await withCopiedLayers((html) => pasteClipboardHTML(store, html, center))
  else await executeClipboardCommand(store, 'paste')
}
