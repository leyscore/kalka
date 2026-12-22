import { describe, expect, test } from 'bun:test'

import { getNodeOrThrow } from '#core-tests/helpers/assert'
import { followed, outline, outlines, reopened } from '#core-tests/helpers/followed'
import { box, component, group, stage, words } from '#core-tests/helpers/stage'

import { FigmaAPI } from '@kalka/core/figma-api'

/** A card component with a group and a button in it, and an instance of the card. */
function setup() {
  const s = stage([
    component('Button', {}, words('Label', { text: 'Buy' })),
    component('Card', {}, group('Group', {}, box('Photo')))
  ])
  const { page, editor } = s
  const { graph } = editor
  const [button, card] = ['Button', 'Card'].map(s.layer)
  graph.createInstance(button.id, card.id)
  const shown = s.place('Card', 'Shown')
  const [shownGroup, shownButton] = graph.getChildren(shown.id)
  const figma = new FigmaAPI(graph)
  const node = (id: string) => figma.wrapNode(getNodeOrThrow(graph, id).id)
  return { graph, page, button, card, shown, shownGroup, shownButton, figma, node }
}

describe('the layers an instance has from its component', () => {
  test('can’t be ungrouped or moved out, and the file still saves', async () => {
    const { graph, shown, shownGroup, shownButton, figma, node } = setup()
    expect(() => figma.ungroup(node(shownGroup.id))).toThrow('in ungroup')
    expect(() => {
      figma.currentPage.appendChild(node(shownButton.id))
    }).toThrow('Node is inside of an instance')
    expect(outline(graph, shown.id)).toBe('Shown(Group(Photo) Button(Label))')
    expect(outlines(await reopened(graph))).toEqual(outlines(graph))
  })

  test('give copies that follow the component they show', async () => {
    const { graph, page, button, shownButton } = setup()
    const copy = graph.cloneTree(shownButton.id, page, { name: 'Copy' })
    expect(copy?.componentId).toBe(button.id)
    graph.createNode('RECTANGLE', button.id, { name: 'Icon' })
    await followed()
    expect(outline(graph, copy?.id ?? '')).toBe('Copy(Label Icon)')
    expect(outlines(await reopened(graph))).toEqual(outlines(graph))
  })
})

test('an instance keeps what was hidden in it once its component is ungrouped', async () => {
  const { graph, page, card, shownButton, figma, node } = setup()
  graph.createInstance(card.id, page, { name: 'Other' })
  figma.ungroup(node(card.id))
  await followed()
  node(shownButton.childIds[0]).visible = false
  await followed()

  const read = await reopened(graph)
  const shown = Array.from(read.getAllNodes()).find(({ name }) => name === 'Shown')
  const button = read.getNode(shown?.childIds[1] ?? '')
  expect(read.getNode(button?.childIds[0] ?? '')?.visible).toBe(false)
})

test('ungrouping a layer that holds nothing leaves it', () => {
  const { graph, page, figma, node } = setup()
  const text = graph.createNode('TEXT', page, { name: 'Title' })
  expect(() => figma.ungroup(node(text.id))).toThrow('in ungroup')
  expect(graph.hasNode(text.id)).toBe(true)
})
