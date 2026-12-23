// The files a copy needs, put inside it: Kalka lays a paste out on its own page, which loads none
// of the site's.
import type { ReadFiles } from './data-url'
import { inlineFonts } from './fonts'
import { inlineImages } from './images'
import { inlineSprites } from './sprites'

/** The copy with its fonts and icons and, unless `images` is false, its images inside it. */
export async function withFiles(html: string, read?: ReadFiles, images = true): Promise<string> {
  const drawn = await inlineSprites(await inlineFonts(html, read), read)
  return images ? inlineImages(drawn, undefined, read) : drawn
}
