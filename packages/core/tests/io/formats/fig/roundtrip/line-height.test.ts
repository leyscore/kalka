import { expect, test } from 'bun:test'

import { createEditor } from '@kalka/core/editor'
import { exportFigFile, parseFigFile } from '@kalka/core/io/formats/fig'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

const smallEnd = [{ start: 2, length: 8, style: { fontSize: 15 } }]

function lineHeights(graph: SceneGraph): Record<string, number | null> {
  const texts = graph.nodesOfType('TEXT')
  return Object.fromEntries(
    texts.map(({ id, name, lineHeight, parentId }) => {
      const inInstance = graph.getNode(parentId ?? '')?.type === 'INSTANCE'
      return [inInstance ? `${name} in an instance` : name || id, lineHeight]
    })
  )
}

test('texts keep the line height they set, Auto included, in a .fig file', async () => {
  const editor = createEditor()
  const { graph } = editor
  const pageId = editor.state.currentPageId
  const add = (name: string, fields: Partial<SceneNode>, parentId = pageId) =>
    graph.createNode('TEXT', parentId, { name, text: '€0 / month', fontSize: 44, ...fields })
  add('Auto', {})
  add('Fixed', { lineHeight: 48 })
  add('Two sizes', { lineHeight: 48, styleRuns: smallEnd })
  add('Two sizes, Auto', { styleRuns: smallEnd })
  for (const [name, own, changed] of [
    ['Fixed to Auto', 24, null],
    ['Auto to fixed', null, 24]
  ] as const) {
    const component = graph.createNode('COMPONENT', pageId, { name })
    add(name, { fontSize: 20, lineHeight: own }, component.id)
    const instance = graph.createInstance(component.id, pageId)
    editor.updateNodeWithUndo(instance?.childIds[0] ?? '', { lineHeight: changed })
  }
  const before = lineHeights(graph)
  expect(before['Fixed to Auto in an instance']).toBeNull()

  const saved = new Uint8Array(await exportFigFile(graph)).buffer
  expect(lineHeights(await parseFigFile(saved, { populate: 'all' }))).toEqual(before)
})
