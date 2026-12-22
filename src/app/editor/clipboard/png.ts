import type { EditorStore } from '@/app/editor/active-store'
import { notificationMessages } from '@/app/i18n/notifications'
import { toast } from '@/app/shell/ui'

const PNG = 'image/png'

/** Copies layers as a PNG at 2x, as Figma's Copy as PNG does, and says so. */
export async function copyLayersAsPNG(store: EditorStore, ids: string[]): Promise<void> {
  if (ids.length === 0) return
  const say = notificationMessages.get()
  if (!('ClipboardItem' in globalThis)) {
    toast.error(say.pngClipboardUnavailable)
    return
  }
  const image = await store.renderExportImage(ids, 2, 'PNG')
  if (!image) return
  const picture = new Blob([new Uint8Array(image)], { type: PNG })
  await navigator.clipboard.write([new ClipboardItem({ [PNG]: picture })])
  toast.info(say.copiedAs({ format: 'PNG' }))
}
