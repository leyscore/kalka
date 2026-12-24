import { describe, expect, test } from 'bun:test'

import { firstPageId } from '#core-tests/helpers/scene'

import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { documentFontStatus } from '#core/text/font/status'
import { FontManager, UnsupportedFontFormatError } from '#core/text/fonts'

function pageWith(props: Partial<SceneNode>) {
  const graph = new SceneGraph()
  const page = firstPageId(graph)
  const text = graph.createNode('TEXT', page, { name: 'Title', text: 'Hello', ...props })
  const manager = new FontManager()
  const layer = { nodeIds: [text.id], nodeNames: ['Title'] }
  return { manager, layer, status: () => documentFontStatus(graph, page, manager) }
}

const load = (manager: FontManager, family: string, source: 'bundled' | 'local' = 'bundled') =>
  manager.markLoaded(family, 'Regular', new ArrayBuffer(8), source)

describe('how faithfully a page is drawn', () => {
  test('is right with every face loaded', () => {
    const { manager, layer, status } = pageWith({ fontFamily: 'Inter', fontWeight: 400 })
    load(manager, 'Inter')
    const { faces, ...page } = status()
    expect(page).toEqual({ faithful: true, issues: [] })
    const face = { family: 'Inter', style: 'Regular', substituteFamily: null, reason: null }
    expect(faces).toEqual([{ ...face, ...layer, status: 'available', source: 'bundled' }])
  })

  test('names the font that stands in for a missing one', () => {
    const { manager, layer, status } = pageWith({ fontFamily: 'Missing Sans', fontWeight: 400 })
    load(manager, 'Inter')
    const { faithful, issues } = status()
    expect(faithful).toBe(false)
    const missing = { family: 'Missing Sans', source: null, reason: null }
    expect(issues).toMatchObject([
      { ...missing, ...layer, status: 'substituted', substituteFamily: 'Inter' }
    ])
  })

  test('tells a style made from another one from a font nothing stands in for', () => {
    const { manager, status } = pageWith({
      fontFamily: 'Example Sans',
      fontWeight: 700,
      styleRuns: [{ start: 1, length: 2, style: { fontFamily: 'Missing Serif', fontWeight: 400 } }]
    })
    load(manager, 'Example Sans', 'local')
    expect(status().issues).toMatchObject([
      { style: 'Bold', status: 'substituted', substituteFamily: 'Example Sans' },
      { family: 'Missing Serif', status: 'unresolved', substituteFamily: null }
    ])
  })

  test('says why an installed font could not be used, until it is', async () => {
    const { manager, status } = pageWith({ fontFamily: 'PingFang SC', fontWeight: 400 })
    load(manager, 'Inter')
    manager.setHostFontLoader((family, style) =>
      Promise.reject(new UnsupportedFontFormatError(family, style))
    )
    expect(await manager.loadLocalFont('PingFang SC')).toBeNull()
    expect(status().issues).toMatchObject([{ reason: 'unsupported-format' }])

    manager.setHostFontLoader(() => Promise.resolve(null))
    expect(await manager.loadLocalFont('PingFang SC')).toBeNull()
    expect(status().issues).toMatchObject([{ reason: 'unsupported-format' }])

    manager.setHostFontLoader(() => Promise.resolve(new ArrayBuffer(8)))
    expect(await manager.loadLocalFont('PingFang SC')).not.toBeNull()
    expect(status().faithful).toBe(true)
  })
})
