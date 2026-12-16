import { nativeImage, type NativeImage } from 'electron'

import { starPixels, TRAY_ICON_SIZE } from './model'

/**
 * The icon in the menu bar or notification area while an agent works, drawn here so the app
 * ships no image for it. On macOS it is a template the menu bar tints for light and dark.
 */
export function trayIcon(platform: NodeJS.Platform = process.platform): NativeImage {
  const template = platform === 'darwin'
  const image = nativeImage.createEmpty()
  for (const scaleFactor of [1, 2]) {
    const size = TRAY_ICON_SIZE * scaleFactor
    image.addRepresentation({
      scaleFactor,
      width: size,
      height: size,
      buffer: starPixels(size, template)
    })
  }
  if (template) image.setTemplateImage(true)
  return image
}
