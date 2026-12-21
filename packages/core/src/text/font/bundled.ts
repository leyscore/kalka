import { IS_BROWSER } from '#core/constants'
import { INTER_3_FAMILY, inter3FontURL } from '#core/text/inter'

const BUNDLED_STYLES: Record<string, readonly string[]> = {
  Inter: ['Regular', 'Medium', 'SemiBold', 'Bold', 'ExtraBold'],
  'Noto Naskh Arabic': ['Regular']
}

/** Where Kalka's own file of a face is, or null when it ships none. */
export function bundledFontURL(family: string, style: string): string | null {
  if (family === INTER_3_FAMILY) return inter3FontURL(style)
  if (!Object.hasOwn(BUNDLED_STYLES, family) || !BUNDLED_STYLES[family].includes(style)) return null
  return `/${family.replaceAll(' ', '')}-${style}.ttf`
}

/** One of Kalka's own files: served with the app, or read from the package outside a browser. */
export async function readBundledFont(url: string): Promise<ArrayBuffer> {
  if (IS_BROWSER) return (await fetch(url)).arrayBuffer()
  const [{ readFile }, { fileURLToPath }] = await Promise.all([
    import(/* @vite-ignore */ 'node:fs/promises'),
    import(/* @vite-ignore */ 'node:url')
  ])
  const assets = new URL('assets/', import.meta.resolve('@kalka/core/package.json'))
  const file = await readFile(fileURLToPath(new URL(`.${url}`, assets)))
  // A small file shares its buffer with others Node read.
  return new Uint8Array(file).buffer
}
