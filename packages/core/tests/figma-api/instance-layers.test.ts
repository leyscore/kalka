import { describe, expect, test } from 'bun:test'

import { exportFigFile } from '@kalka/core'
import { FigmaAPI } from '@kalka/core/figma-api'
import { SceneGraph } from '@kalka/scene-graph'

/** An instance whose label comes from its component, or sits in a slot. */
function setup(kind: 'fixed' | 'slot') {
  const api = new FigmaAPI(new SceneGraph())
  const component = api.createComponent()
  const body = kind === 'slot' ? component.createSlot() : api.createFrame()
  if (kind === 'fixed') component.appendChild(body)
  const label = api.createRectangle()
  label.name = 'Label'
  body.appendChild(label)
  const [shownBody] = component.createInstance().children
  const [shownLabel] = shownBody.children
  return { api, shownBody, shownLabel }
}

type Setup = ReturnType<typeof setup>

const WRAPS: Array<[string, (layers: Setup) => unknown]> = [
  ['group', ({ api, shownBody, shownLabel }) => api.group([shownLabel], shownBody)],
  ['flatten', ({ api, shownBody, shownLabel }) => api.flatten([shownLabel], shownBody)],
  [
    'union',
    ({ api, shownLabel }) =>
      api.booleanOperation('UNION', [shownLabel.id, api.createRectangle().id])
  ],
  ['createComponentFromNode', ({ api, shownLabel }) => api.createComponentFromNode(shownLabel)]
]

describe('layers inside an instance', () => {
  test.each(WRAPS)('%s refuses the ones that come from its component', async (name, wrap) => {
    const layers = setup('fixed')
    expect(() => wrap(layers)).toThrow(`in ${name}: Cannot move node`)
    expect(layers.shownBody.children.map(({ name: shown }: { name: string }) => shown)).toEqual([
      'Label'
    ])
    expect((await exportFigFile(layers.api.graph)).length).toBeGreaterThan(0)
  })

  test.each(WRAPS)('%s works in a slot, and the document saves', async (_name, wrap) => {
    const layers = setup('slot')
    wrap(layers)
    expect((await exportFigFile(layers.api.graph)).length).toBeGreaterThan(0)
  })

  test('a copy of one goes on the page, and of one in a slot beside it', async () => {
    const fixed = setup('fixed')
    expect(fixed.shownLabel.clone().parent?.id).toBe(fixed.api.currentPage.id)
    expect(fixed.shownBody.children).toHaveLength(1)
    const slot = setup('slot')
    expect(slot.shownLabel.clone().parent?.id).toBe(slot.shownBody.id)
    for (const { api } of [fixed, slot])
      expect((await exportFigFile(api.graph)).length).toBeGreaterThan(0)
  })
})
