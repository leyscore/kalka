import {
  generateFaviconFiles,
  initFaviconIconSettings,
  stringToSvg as stringToSVG
} from '@realfavicongenerator/generate-favicon'
import sharp from 'sharp'

import { type Artwork, drawTile, readArtwork, recolor } from './artwork.ts'
import { BRAND } from './config.ts'

export type Icons = ReadonlyMap<string, Buffer>

/** Names of the generator that are not `brand/<name>`. The app writes its manifest itself. */
const RENAMED: Record<string, string | undefined> = {
  'favicon.ico': 'favicon.ico',
  'apple-touch-icon.png': 'apple-touch-icon.png',
  'web-app-manifest-512x512.png': 'brand/pwa-maskable-512.png',
  'web-app-manifest-192x192.png': undefined,
  'site.webmanifest': undefined
}

/** What browsers and platforms ask a site for. */
async function drawFavicons({ adapter, mark, micro }: Artwork): Promise<Array<[string, Buffer]>> {
  const settings = initFaviconIconSettings()
  settings.desktop.darkIconType = 'specific'
  // Tiles come with their background: the generator would add one with a clip path, whose number
  // grows with each icon of the process, so that the same artwork gives different bytes.
  settings.touch.icon = stringToSVG(drawTile(mark, adapter), adapter)
  settings.webAppManifest.icon = stringToSVG(
    drawTile(mark, adapter, { scale: BRAND.maskableScale }),
    adapter
  )
  const favicon = drawTile(micro, adapter, { isRounded: true })
  const generated = await generateFaviconFiles(
    { icon: stringToSVG(favicon, adapter), darkIcon: stringToSVG(favicon, adapter) },
    { icon: settings, path: '/brand/', skipMetadataInjection: true },
    adapter
  )
  const icons: Array<[string, Buffer]> = []
  for (const [name, content] of Object.entries(generated)) {
    const file = Object.hasOwn(RENAMED, name) ? RENAMED[name] : `brand/${name}`
    if (!file) continue
    const bytes = content instanceof Blob ? new Uint8Array(await content.arrayBuffer()) : content
    icons.push([file, Buffer.from(bytes)])
  }
  return icons
}

/** All the icons of the brand, by path in the public folder of a site. */
export async function drawIcons(root: string): Promise<Icons> {
  const artwork = await readArtwork(root)
  const { adapter, mark, micro } = artwork
  const tile = Buffer.from(drawTile(mark, adapter, { isRounded: true }))
  const vectors = {
    'brand/app-icon.svg': tile,
    'brand/mark.svg': mark,
    'brand/mark-dark.svg': recolor(mark, adapter, BRAND.paper),
    'brand/mark-mono.svg': recolor(mark, adapter, BRAND.ink),
    'brand/mark-mono-dark.svg': recolor(mark, adapter, BRAND.paper),
    'brand/mark-micro.svg': micro,
    'brand/mark-micro-dark.svg': recolor(micro, adapter, BRAND.paper)
  }
  const icons = new Map(await drawFavicons(artwork))
  for (const [file, svg] of Object.entries(vectors)) icons.set(file, Buffer.from(svg))
  icons.set('brand/app-icon-1024.png', await sharp(tile).png().toBuffer())
  for (const size of [192, 512])
    icons.set(`brand/pwa-${size}.png`, await sharp(tile).resize(size, size).png().toBuffer())
  return icons
}
