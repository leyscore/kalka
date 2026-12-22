import { expect, test } from '@playwright/test'

import type { FontManager } from '#core/text/fonts'

import { useEditor } from '#tests/helpers/editor/session'

const editor = useEditor('/?test&no-chrome&no-rulers')

for (const family of ['Geist', 'Geist Mono', 'Roboto Mono']) {
  test(`${family} is fetched from Fontsource when it is the only provider`, async () => {
    // The font comes from the real service.
    test.setTimeout(60_000)
    const font = await editor.page.evaluate(async (name) => {
      const path = '/packages/core/src/text/index.ts'
      const { fontManager }: { fontManager: FontManager } = await import(path)
      const others = { google: false, bunny: false, fontshare: false }
      fontManager.setOnlineFontProviders({ ...others, fontsource: true })
      const file = await fontManager.loadRemoteFont(name, 'Regular', { characters: 'Browser font' })
      return { size: file?.byteLength, from: fontManager.loadedFontSource(name, 'Regular') }
    }, family)

    expect(font.from).toBe('fontsource')
    expect(font.size).toBeGreaterThan(1_000)
  })
}
