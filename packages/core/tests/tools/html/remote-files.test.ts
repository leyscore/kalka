import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { SceneGraph, writtenSource } from '@kalka/scene-graph'

import { missingRemoteFiles, setRemoteFileFetch, withRemoteFiles } from '#core/tools/html/remote'

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])
const MP4 = new Uint8Array([0, 0, 0, 24, ...new TextEncoder().encode('ftypisom'), 1])
const WOFF2 = new Uint8Array([...new TextEncoder().encode('wOF2'), 5, 6])

let asked: { url: string; init?: RequestInit }[] = []
let site: Record<string, string | Uint8Array<ArrayBuffer>> = {}

beforeEach(() => {
  asked = []
  site = {}
  setRemoteFileFetch(async (url, init) => {
    asked.push({ url, init })
    return url in site ? new Response(site[url]) : new Response('<p>Gone</p>', { status: 404 })
  })
})
afterEach(() => setRemoteFileFetch(null))

async function bring(html: string, graph = new SceneGraph()) {
  const code = await withRemoteFiles(graph, { html })
  return { graph, html: code.html, missing: missingRemoteFiles(graph, code) }
}

describe('the files a page takes from other sites', () => {
  test('a linked sheet goes in the page with the sheets and pictures it brings', async () => {
    site = {
      'https://cdn.test/css/a.css':
        '@import "b.css" layer(base) (min-width: 10px); .a { background: url(../i.png) }',
      'https://cdn.test/css/b.css': '.b { color: red }',
      'https://cdn.test/i.png': PNG
    }
    const { html, graph, missing } = await bring(
      '<link rel="stylesheet" href="https://cdn.test/css/a.css" media="screen"><p class="a">A</p>'
    )
    expect(html).toContain('<style data-kalka-source="https://cdn.test/css/a.css" media="screen">')
    expect(html).toContain('@layer base {\n@media (min-width: 10px) {\n.b { color: red }')
    const [hash] = [...graph.images.keys()]
    expect(html).toContain(`.a { background: url("kalka-image:${hash}") }`)
    expect(html).toEndWith('<p class="a">A</p>')
    expect(missing).toEqual([])
  })

  test('fonts are kept with the document, only those whose letters the page has', async () => {
    site = { 'https://f.test/latin.woff2': WOFF2, 'https://f.test/greek.woff2': WOFF2 }
    const code = `<style>
      @font-face { font-family: "Mine"; font-weight: bold; src: url(https://f.test/a.ttf) format("truetype"), url("https://f.test/latin.woff2") format("woff2"); unicode-range: U+0000-00FF }
      @font-face { font-family: "Mine"; src: url(https://f.test/greek.woff2); unicode-range: U+0370-03FF }
    </style><h1>Hi</h1>`
    const { html, graph, missing } = await bring(code)
    expect(html).toBe(code)
    expect(asked.map(({ url }) => url)).toEqual(['https://f.test/latin.woff2'])
    expect(graph.fonts.get('Mine')?.faces).toMatchObject([{ weight: '700', style: 'normal' }])
    expect(missing).toEqual([])
  })

  test('pictures and clips become those of the document, the sharpest of a srcset', async () => {
    site = {
      'https://m.test/s.png': PNG,
      'https://m.test/l.png': new Uint8Array([...PNG, 9]),
      'https://m.test/v.mp4': MP4
    }
    const { html } = await bring(
      '<img src="https://m.test/s.png" srcset="https://m.test/s.png 400w, https://m.test/l.png 1800w"><video poster="//m.test/s.png"><source src="https://m.test/v.mp4"></video>'
    )
    expect(html).toMatch(
      /^<img src="kalka-image:(\w+)" srcset="kalka-image:\w+ 1800w"><video poster="kalka-image:\1"><source src="kalka-image:\w+"><\/video>$/
    )
    expect(asked).toHaveLength(3)
  })

  test('asks without cookies or a referrer, and never a script or a private address', async () => {
    const code =
      '<script src="https://x.test/a.js"></script><iframe src="https://x.test/"></iframe><img src="https://192.168.1.1/a.png"><img src="https://router.local/a.png"><img src="http://x.test/a.png"><img src="https://x.test/gone.png">'
    const { html, missing } = await bring(code)
    expect(html).toBe(code)
    expect(asked).toHaveLength(1)
    expect(asked[0]).toMatchObject({
      url: 'https://x.test/gone.png',
      init: { credentials: 'omit', referrerPolicy: 'no-referrer' }
    })
    expect(missing).toEqual(['x.test'])
  })

  test('takes only what the file is asked to be', async () => {
    site = { 'https://x.test/a.png': '<html></html>', 'https://x.test/a.css': '<!doctype html>' }
    const code =
      '<link rel="stylesheet" href="https://x.test/a.css"><img src="https://x.test/a.png">'
    expect((await bring(code)).html).toBe(code)
  })

  test('a sheet cannot end the style it goes in, and a comment is no address', async () => {
    site = {
      'https://x.test/a.css':
        'p::after { content: "</style><img src=x>" } /* url(https://x.test/n.png) */'
    }
    const { html } = await bring('<link rel="stylesheet" href="https://x.test/a.css"><p>A</p>')
    expect(html.match(/<\/style/g)).toHaveLength(1)
    expect(asked).toHaveLength(1)
  })

  test('the link of a font service stays, and is no missing file', async () => {
    const address = 'https://fonts.googleapis.com/css2?family=Lobster:wght@400;700&amp;display=swap'
    site = {
      [address.replace('&amp;', '&')]:
        '@font-face { font-family: Lobster; src: url(https://fonts.gstatic.com/l.woff2) }'
    }
    const code = `<link rel="stylesheet" href="${address}"><p>A</p>`
    expect(await bring(code)).toMatchObject({ html: code, missing: [] })
    expect(asked).toHaveLength(1)
  })

  test('an element after a sheet keeps its id', async () => {
    site = { 'https://x.test/a.css': 'p { color: red }' }
    const html = '<link rel="stylesheet" href="https://x.test/a.css"><p>A</p>'
    const before = writtenSource({ html })
      ?.elements(0)
      .find(({ name }) => name === 'p')?.id
    const code = await withRemoteFiles(new SceneGraph(), { html })
    const after = writtenSource(code)
      ?.elements(0)
      .find(({ name }) => name === 'p')?.id
    expect(before).toBeDefined()
    expect(after).toBe(before)
  })
})
