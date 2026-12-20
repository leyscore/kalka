import { describe, expect, test } from 'bun:test'

import {
  keepUnchangedKalkaFiles,
  readKalkaFolder,
  writeKalkaFolder,
  type KalkaFile
} from '#core/io/formats/kalka'

import { sampleDocument } from './sample'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

function asMap(files: readonly KalkaFile[]): Map<string, Uint8Array> {
  return new Map(files.map((file) => [file.path, file.content]))
}

function textOf(files: readonly KalkaFile[], path: string): string {
  const file = files.find((entry) => entry.path === path)
  if (!file) throw new Error(`No ${path}`)
  return decoder.decode(file.content)
}

/** A folder as a person left it after editing it by hand: comments, other spacing, a new element. */
async function handEditedFolder() {
  const files = asMap(await writeKalkaFolder(sampleDocument()))
  const home = decoder.decode(files.get('pages/home.html'))
  const edited = home
    .replace('<body', '<!-- Edited in my editor -->\n<body')
    .replace('</body>', '  <div style="width: 40px; height: 40px"></div>\n\n</body>')
  files.set('pages/home.html', encoder.encode(edited))
  const project = decoder.decode(files.get('project.json'))
  files.set('project.json', encoder.encode(JSON.stringify(JSON.parse(project))))
  return { files, edited }
}

describe('saving a Kalka folder over itself', () => {
  test('keeps hand-edited files byte for byte when the document did not change', async () => {
    const { files, edited } = await handEditedFolder()
    const graph = readKalkaFolder(files)
    const saved = keepUnchangedKalkaFiles(graph, await writeKalkaFolder(graph), files)
    expect(textOf(saved, 'pages/home.html')).toBe(edited)
    expect(textOf(saved, 'project.json')).toBe(decoder.decode(files.get('project.json')))
    for (const file of saved) expect(file.content).toEqual(files.get(file.path) ?? new Uint8Array())
  })

  test('rewrites only the page whose layers changed', async () => {
    const { files, edited } = await handEditedFolder()
    const graph = readKalkaFolder(files)
    const pricing = graph.getPages().find((page) => page.name === 'Pricing & plans')
    if (!pricing) throw new Error('No pricing page')
    graph.createNode('RECTANGLE', pricing.id, { name: 'New box', width: 10, height: 10 })
    const saved = keepUnchangedKalkaFiles(graph, await writeKalkaFolder(graph), files)
    expect(textOf(saved, 'pages/home.html')).toBe(edited)
    expect(textOf(saved, 'pages/pricing-plans.html')).toContain('New box')
  })

  test('rewrites a page when a layer on it changed', async () => {
    const { files, edited } = await handEditedFolder()
    const graph = readKalkaFolder(files)
    const card = [...graph.getAllNodes()].find((node) => node.name === 'Card')
    if (!card) throw new Error('No card')
    graph.updateNode(card.id, { name: 'Renamed card' })
    const saved = keepUnchangedKalkaFiles(graph, await writeKalkaFolder(graph), files)
    expect(textOf(saved, 'pages/home.html')).not.toBe(edited)
    expect(textOf(saved, 'pages/home.html')).toContain('Renamed card')
  })

  test('rewrites every page when what pages share changed', async () => {
    const { files, edited } = await handEditedFolder()
    const graph = readKalkaFolder(files)
    const variable = [...graph.variables.values()].find((entry) => entry.name === 'space/md')
    if (!variable) throw new Error('No variable')
    variable.name = 'space/medium'
    const saved = keepUnchangedKalkaFiles(graph, await writeKalkaFolder(graph), files)
    expect(textOf(saved, 'pages/home.html')).not.toBe(edited)
    expect(textOf(saved, 'design-system/tokens.json')).toContain('medium')
  })

  test('writes everything when there is no folder yet', async () => {
    const graph = sampleDocument()
    const written = await writeKalkaFolder(graph)
    expect(keepUnchangedKalkaFiles(graph, written, new Map())).toEqual(written)
  })
})
