import { describe, expect, test } from 'bun:test'

import type { SceneGraph } from '@kalka/scene-graph'

import { readKalkaFolder, writeKalkaFolder, type KalkaFile } from '#core/io/formats/kalka'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

const PROJECT = JSON.stringify({
  format: 'kalka',
  version: 1,
  root: { id: '0:0' },
  pages: [{ id: '0:1', name: 'Home', file: 'pages/home.html' }]
})

/** A page written by hand, with what Kalka does not edit among its layers. */
const PAGE = `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <title>Home</title>
  <meta name="viewport" content="width=device-width">
  <link rel="icon" href="/favicon.svg">
  <script type="module" src="./app.js"></script>
  <link rel="stylesheet" href="../styles.css">
</head>
<body>
  <!-- Hero, edited by hand -->
  <div data-kalka-id="0:2" data-kalka-name="Hero" style="width: 400px; height: 300px">
    <style>.hero:hover { opacity: 0.9 }</style>
    <span data-kalka-id="0:3" data-kalka-name="Title" style="font-size: 32px">Hello</span>
    <my-counter count="3"><span>3</span></my-counter>
    <svg width="10" height="10"><circle cx="5" cy="5" r="5"></circle></svg>
  </div>
  <script>window.ready = true</script>
</body>
</html>
`

function folder(page = PAGE): Map<string, Uint8Array> {
  return new Map([
    ['project.json', encoder.encode(PROJECT)],
    ['pages/home.html', encoder.encode(page)]
  ])
}

function pageText(files: readonly KalkaFile[]): string {
  const file = files.find((entry) => entry.path === 'pages/home.html')
  if (!file) throw new Error('No page')
  return decoder.decode(file.content)
}

function asMap(files: readonly KalkaFile[]): Map<string, Uint8Array> {
  return new Map(files.map((file) => [file.path, file.content]))
}

describe('markup Kalka does not edit in a Kalka folder', () => {
  test('is kept through a save, in its place', async () => {
    const graph = readKalkaFolder(folder())
    const html = pageText(await writeKalkaFolder(graph))

    expect(html).toContain('<meta name="viewport" content="width=device-width">')
    expect(html).toContain('<link rel="icon" href="/favicon.svg">')
    expect(html).toContain('<script type="module" src="./app.js"></script>')
    expect(html).toContain('<!-- Hero, edited by hand -->')
    expect(html).toContain('<style>.hero:hover { opacity: 0.9 }</style>')
    expect(html).toContain('<my-counter count="3"><span>3</span></my-counter>')
    expect(html).toContain('<circle cx="5" cy="5" r="5"></circle>')
    expect(html).toContain('<script>window.ready = true</script>')
    // Kalka's own head elements are written once, not kept as well.
    expect(html.match(/<title>/g)).toHaveLength(1)
    expect(html.match(/charset/g)).toHaveLength(1)

    // Each piece stays where it was among the layers.
    const order = ['Hero, edited', '<style>', 'Title', '<my-counter', '<svg', 'window.ready']
    const at = order.map((needle) => html.indexOf(needle))
    expect(at.every((index) => index >= 0)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    expect(html.indexOf('app.js')).toBeLessThan(html.indexOf('</head>'))
  })

  test('reads back as the same layers and the same kept markup', async () => {
    const graph = readKalkaFolder(folder())
    const again = readKalkaFolder(asMap(await writeKalkaFolder(graph)))
    const names = (g: SceneGraph) => [...g.getAllNodes()].map((node) => node.name)
    expect(names(again)).toEqual(names(graph))
    for (const node of graph.getAllNodes())
      expect(again.getNode(node.id)?.keptHTML ?? []).toEqual(node.keptHTML)
    // A second save writes the same bytes.
    expect(pageText(await writeKalkaFolder(again))).toBe(pageText(await writeKalkaFolder(graph)))
  })

  test('follows a layer it was after, and stays when that layer is deleted', async () => {
    const graph = readKalkaFolder(folder())
    graph.deleteNode('0:3')
    const html = pageText(await writeKalkaFolder(graph))
    expect(html).not.toContain('Hello')
    expect(html).toContain('<my-counter count="3">')
    expect(html).toContain('<style>.hero:hover')
  })
})
