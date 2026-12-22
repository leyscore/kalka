import { describe, expect, test } from 'bun:test'

import { drawn } from '#core-tests/helpers/drawn'

import * as core from '@kalka/core'
import { AUTHORING_EXAMPLES, JSX_REFERENCE } from '@kalka/design-jsx'
import { SceneGraph } from '@kalka/scene-graph'

import { CODEGEN_PROMPT } from '#core/tools'

/** The variables the examples use: what each is worth in the first mode and in the tight one. */
const NUMBERS = {
  'Space/small': [9, 3],
  'Space/medium': [18, 10],
  'Type/body': [13, 12],
  'Type/body-leading': [22, 17],
  'Type/body-tracking': [0.4, 0]
}

function tokens() {
  const graph = new SceneGraph()
  graph.addCollection({
    id: 'type',
    name: 'Type and space',
    modes: ['loose', 'tight'].map((modeId) => ({ modeId, name: modeId })),
    defaultModeId: 'loose',
    variableIds: []
  })
  for (const [id, [loose, tight]] of Object.entries(NUMBERS))
    graph.addVariable({
      id,
      name: id,
      type: 'FLOAT',
      collectionId: 'type',
      valuesByMode: { loose, tight },
      description: '',
      hiddenFromPublishing: false
    })
  return graph
}

describe('the examples agents are given', () => {
  test.each([...AUTHORING_EXAMPLES])(
    '$title: draws a note and is in the reference',
    async ({ jsx }) => {
      const { layer, children } = await drawn(jsx, { graph: tokens() })
      expect(layer).toMatchObject({ layoutMode: 'VERTICAL', width: 280 })
      expect(layer.height).toBeGreaterThan(40)
      expect(new Set(children.map(({ type }) => type))).toEqual(new Set(['TEXT']))
      expect(JSX_REFERENCE).toContain(jsx)
    }
  )

  test('use the variables of the mode they are drawn in', async () => {
    const graph = tokens()
    const tight = graph.createNode('FRAME', graph.getPages()[0].id, {
      variableModes: { type: 'tight' }
    })
    const bound = AUTHORING_EXAMPLES.filter(({ jsx }) => jsx.includes('designVar'))
    expect(bound).toHaveLength(1)
    const { layer, children } = await drawn(bound[0].jsx, { graph, parentId: tight.id })
    const padding = 'Space/medium'
    expect(layer).toMatchObject({
      itemSpacing: 3,
      paddingTop: 10,
      boundVariables: {
        itemSpacing: 'Space/small',
        paddingTop: padding,
        paddingRight: padding,
        paddingBottom: padding,
        paddingLeft: padding
      }
    })
    expect(children).toMatchObject([
      {
        fontSize: 12,
        lineHeight: 17,
        letterSpacing: 0,
        boundVariables: {
          fontSize: 'Type/body',
          lineHeight: 'Type/body-leading',
          letterSpacing: 'Type/body-tracking'
        }
      }
    ])
  })
})

test('the code generation prompt holds the reference once', () => {
  expect(core.CODEGEN_PROMPT).toBe(CODEGEN_PROMPT)
  expect(CODEGEN_PROMPT.split(JSX_REFERENCE)).toHaveLength(2)
})
