import type { Page, Route } from '@playwright/test'

interface FontFile {
  family: string
  subset: string
  data: Buffer
  format?: 'ttf' | 'otf'
}

const FILES = 'https://cdn.jsdelivr.net/fontsource/fonts/kalka-fixture-'
const LICENSES = 'https://cdn.jsdelivr.net/npm/@fontsource/'
const CATALOG = 'https://api.fontsource.org/v1/fonts'

/** Answers for Fontsource with fonts of the repository, so text is drawn with real glyphs. */
export async function mockFontsource(page: Page, fonts: readonly FontFile[]) {
  const counts = { downloads: 0 }

  /** A font by its id, which is its rank. */
  const fontAt = (id: string) => {
    const font = fonts[Number(id)]
    if (!font) throw new Error(`No such test font: ${id}`)
    return font
  }
  const about = ({ family, subset }: FontFile, id: number | string) => ({
    id: String(id),
    family,
    license: 'OFL-1.1',
    defSubset: subset
  })
  const listed = (font: FontFile, id: number) => ({
    ...about(font, id),
    variable: false,
    weights: [400],
    styles: ['normal'],
    subsets: [font.subset]
  })
  const detailed = (id: string) => {
    const font = fontAt(id)
    const { subset, format = 'ttf' } = font
    const url = { [format]: `${FILES}${id}.${format}` }
    return {
      ...about(font, id),
      unicodeRange: {},
      variants: { 400: { normal: { [subset]: { url } } } }
    }
  }

  function reply(url: string): Parameters<Route['fulfill']>[0] {
    if (url.startsWith(LICENSES)) return { body: 'SIL OPEN FONT LICENSE Version 1.1' }
    if (url.startsWith(FILES)) {
      const { data, format = 'ttf' } = fontAt(url.slice(FILES.length).split('.')[0])
      counts.downloads += 1
      return { body: data, contentType: `font/${format}` }
    }
    const id = new URL(url).pathname.split('/')[3]
    return { json: id ? detailed(id) : fonts.map(listed) }
  }

  const answered = ({ href }: URL) => [FILES, LICENSES, CATALOG].some((at) => href.startsWith(at))
  const answer = (route: Route) =>
    route.fulfill({
      ...reply(route.request().url()),
      headers: { 'access-control-allow-origin': '*' }
    })
  await page.route(answered, answer)
  return { counts, dispose: () => page.unroute(answered, answer) }
}
