import type { Page, Route } from '@playwright/test'

/** Answers for Google Fonts, whose list and files it counts here, outside the page. */
export async function mockGoogleFonts(page: Page, families = ['Inter', 'Kalka Google Font']) {
  const counts = { metadata: 0, previews: 0 }
  const answers: Record<string, (route: Route, url: URL) => Promise<void>> = {
    'fonts.google.com': (route) => {
      counts.metadata += 1
      const list = families.map((family) => ({ family, axes: [], fonts: { 400: {} } }))
      return route.fulfill({ json: { familyMetadataList: list } })
    },
    'fonts.googleapis.com': (route, url) => {
      const [family] = (url.searchParams.get('family') ?? 'Inter').split(':')
      const file = `https://fonts.kalka.test/${encodeURIComponent(family)}.ttf`
      const face = `font-family: '${family}'; font-weight: 400; font-style: normal; src: url(${file}) format('truetype');`
      return route.fulfill({ contentType: 'text/css', body: `@font-face { ${face} }` })
    },
    'fonts.kalka.test': (route) => {
      counts.previews += 1
      return route.fulfill({ body: Buffer.alloc(8) })
    }
  }
  const answered = ({ hostname, pathname }: URL) =>
    hostname === 'fonts.google.com'
      ? pathname.startsWith('/metadata/fonts')
      : Object.hasOwn(answers, hostname)
  const answer = (route: Route) => {
    const url = new URL(route.request().url())
    return answers[url.hostname](route, url)
  }
  await page.route(answered, answer)
  return { counts, dispose: () => page.unroute(answered, answer) }
}
