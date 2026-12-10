import { describe, expect, test } from 'bun:test'

import {
  absoluteCSS,
  absoluteSrcset,
  isWebPageResponse,
  webPageFileName
} from '@/app/document/io/web/page'

describe('opening a web page from its link', () => {
  test('a page is told from a design file by its type, or by a path that names no file', () => {
    const site = new URL('https://affloo.com/')
    expect(isWebPageResponse(site, 'text/html; charset=utf-8', '')).toBe(true)
    expect(isWebPageResponse(site, null, '')).toBe(true)
    expect(
      isWebPageResponse(new URL('https://a.test/x.fig'), 'application/octet-stream', 'x.fig')
    ).toBe(false)
    expect(isWebPageResponse(new URL('https://a.test/x.fig'), null, 'x.fig')).toBe(false)
  })

  test('the document is named after the site and the page', () => {
    expect(webPageFileName(new URL('https://www.affloo.com/'))).toBe('affloo.com.html')
    expect(webPageFileName(new URL('https://a.test/pricing/teams.html?x=1'))).toBe(
      'a.test pricing teams.html'
    )
  })

  test('addresses in a stylesheet point where they did from its own folder', () => {
    const base = new URL('https://a.test/_next/static/css/app.css')
    expect(absoluteCSS('a{background:url(../media/dot.svg)}', base)).toBe(
      'a{background:url("https://a.test/_next/static/media/dot.svg")}'
    )
    expect(absoluteCSS("@font-face{src:url('/f.woff2')}", base)).toBe(
      "@font-face{src:url('https://a.test/f.woff2')}"
    )
    expect(absoluteCSS('b{mask:url(data:image/svg+xml;utf8,x)}', base)).toBe(
      'b{mask:url("data:image/svg+xml;utf8,x")}'
    )
    expect(absoluteCSS('@import "theme.css";', base)).toBe(
      '@import "https://a.test/_next/static/css/theme.css";'
    )
  })

  test('each candidate of a srcset keeps its descriptor', () => {
    expect(absoluteSrcset('/a.png 1x, b.png 2x', new URL('https://a.test/p/'))).toBe(
      'https://a.test/a.png 1x, https://a.test/p/b.png 2x'
    )
    expect(
      absoluteSrcset(
        '/i/w_640,q_80/a.jpg 640w, /i/w_1280,q_80/a.jpg 1280w',
        new URL('https://a.test/')
      )
    ).toBe('https://a.test/i/w_640,q_80/a.jpg 640w, https://a.test/i/w_1280,q_80/a.jpg 1280w')
  })
})
