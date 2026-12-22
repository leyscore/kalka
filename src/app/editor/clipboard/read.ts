import { designHTML } from './last-copy'
import { systemDevice } from './system'
import type { ClipboardDevice } from './system/device'

/** The layers on the computer's clipboard, or the last ones copied here when it cannot say. */
export async function readClipboardHTML(
  device: ClipboardDevice = systemDevice()
): Promise<string | null> {
  return designHTML(await device.read())
}
