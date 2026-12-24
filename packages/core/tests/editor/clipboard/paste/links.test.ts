import { describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'
import { paintOf } from '#core-tests/helpers/sketch'

import { createEditor } from '@kalka/core/editor'
import type { SceneNode } from '@kalka/scene-graph'

const red = { r: 1, g: 0, b: 0, a: 1 }

/** A document with a layer that uses a fill and an effect style, both defined on its page. */
function documentWithStyles() {
  const editor = createEditor()
  const { graph } = editor
  const page = editor.state.currentPageId
  const source = expectDefined(graph.getNode(page), 'page').source
  const styled = (name: string, fields: Partial<SceneNode>) =>
    graph.createNode('RECTANGLE', page, {
      name,
      visible: false,
      source: { ...source, id: name },
      ...fields
    })
  styled('Red', {
    sharedStyleType: 'FILL',
    fills: [paintOf(red)]
  })
  styled('Glow', { sharedStyleType: 'EFFECT' })
  const card = graph.createNode('FRAME', page, { name: 'Card' })
  graph.updateNode(card.id, { fillStyleId: 'Red', effectStyleId: 'Glow' })
  editor.select([card.id])
  return { editor, graph, card }
}

const stylesOf = (editor: ReturnType<typeof createEditor>) =>
  [...editor.graph.getAllNodes()].filter((node) => node.sharedStyleType !== null)

describe('what a pasted layer refers to', () => {
  test('every style comes along to another document, as a layer of its own', async () => {
    const { editor } = documentWithStyles()
    const { snapshot } = await editor.prepareCopy()
    const other = createEditor()
    await other.pasteSnapshot(expectDefined(snapshot, 'snapshot'))

    const styles = stylesOf(other)
    expect(styles.map((style) => style.name).toSorted()).toEqual(['Glow', 'Red'])
    for (const style of styles) expect(other.graph.getNode(style.id)).toBe(style)
    const [pasted] = other.getSelectedNodes()
    const named = (name: string) => styles.find((style) => style.name === name)?.source.id
    expect(pasted.fillStyleId).toBe(expectDefined(named('Red'), 'Red'))
    expect(pasted.effectStyleId).toBe(expectDefined(named('Glow'), 'Glow'))

    other.undoAction()
    expect(stylesOf(other)).toEqual([])
    other.redoAction()
    expect(stylesOf(other)).toHaveLength(2)
  })

  test('a copy pastes without the styles and modes that did not come with it', async () => {
    const { editor, graph, card } = documentWithStyles()
    const themes = graph.createCollection('Themes')
    graph.updateNode(card.id, {
      strokeStyleId: 'Deleted',
      variableModes: { [themes.id]: themes.defaultModeId }
    })
    const { html } = await editor.prepareCopy()
    const other = createEditor()
    await other.pasteFromHTML(html)

    const [pasted] = other.getSelectedNodes()
    expect(pasted.name).toBe('Card')
    expect(pasted.strokeStyleId).toBeNull()
    expect(pasted.variableModes).toEqual({})
    expect(pasted.fillStyleId).not.toBeNull()
  })
})
