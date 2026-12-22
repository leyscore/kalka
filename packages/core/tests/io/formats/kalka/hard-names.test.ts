import { expect, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

import { readKalkaFolder, writeKalkaFolder, type KalkaFile } from '#core/io/formats/kalka'

function reread(files: readonly KalkaFile[]): SceneGraph {
  return readKalkaFolder(new Map(files.map((file) => [file.path, file.content])))
}

function pagePaths(files: readonly KalkaFile[]): string[] {
  return files.map((file) => file.path).filter((path) => path.startsWith('pages/'))
}

test('names page files so that every disk takes them', async () => {
  const graph = new SceneGraph()
  const names = [
    'CON',
    'nul',
    'Com1',
    'console',
    'a'.repeat(400),
    '日'.repeat(300),
    '日'.repeat(300)
  ]
  const [first] = graph.getPages()
  graph.updateNode(first.id, { name: names[0] })
  for (const name of names.slice(1)) graph.addPage(name)

  const files = await writeKalkaFolder(graph)
  const paths = pagePaths(files)

  expect(paths).toEqual(
    expect.arrayContaining([
      'pages/con-page.html',
      'pages/nul-page.html',
      'pages/com1-page.html',
      'pages/console.html'
    ])
  )
  expect(new Set(paths).size).toBe(names.length)
  for (const path of paths) {
    expect(new TextEncoder().encode(path.slice('pages/'.length)).length).toBeLessThanOrEqual(255)
  }
  expect(
    reread(files)
      .getPages()
      .map((page) => page.name)
  ).toEqual(names)
})

test('writes no null character into a page', async () => {
  const graph = new SceneGraph()
  const text = graph.createNode('TEXT', graph.getPages()[0].id, {
    name: 'La\0bel',
    text: 'pas\0ted'
  })

  const files = await writeKalkaFolder(graph)

  for (const file of files) expect(file.content.includes(0)).toBe(false)
  expect(reread(files).getNode(text.id)?.name).toBe('Label')
})

test('writes a layer whose written CSS holds a value that is no color', async () => {
  const graph = new SceneGraph()
  const layer = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
    style: { color: 'blur(3px)', 'box-shadow': 'blur(3px)' }
  })

  expect(reread(await writeKalkaFolder(graph)).getNode(layer.id)).toBeDefined()
})
