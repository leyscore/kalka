import { expect, test } from 'bun:test'

import { reopenLayer } from '#core-tests/helpers/fig/file'
import { guid } from '#core-tests/helpers/fig/guid'
import { modeOf, openNestedBinding, PLACED_SPACE } from '#core-tests/helpers/fig/nested-binding'

import { createEditor } from '@kalka/core/editor'

test('each binding of an opened instance counts in the units of what declares it', () => {
  const alias = { alias: { guid: guid(7, 293742) } }
  const { nested } = openNestedBinding({
    changeInner: (record) => {
      const variableData = { dataType: 'ALIAS', value: alias }
      record.variableConsumptionMap = {
        entries: [{ variableField: 'STACK_SPACING', variableData }]
      }
    }
  })

  // One variable of 12, bound by the innermost component, and by the placed instance.
  expect(nested.boundVariables).toMatchObject({
    itemSpacing: PLACED_SPACE,
    paddingLeft: PLACED_SPACE
  })
  expect(nested).toMatchObject({ itemSpacing: 3, paddingLeft: 6 })
  expect(nested.variableBindingScales).toMatchObject({ itemSpacing: 0.25, paddingLeft: 0.5 })
})

test('a binding of the placed instance follows its variable, and leaves the component alone', async () => {
  const { graph, placed, nested, template } = openNestedBinding()
  const siblings = [placed, template].map(({ parentId }) => graph.getChildren(parentId ?? ''))
  expect(graph.getChildren(placed.id)).toEqual([nested])
  expect(siblings[1]).toEqual([template])
  expect(nested).toMatchObject({ paddingLeft: 6, width: 13.5 })
  expect(nested.boundVariables.paddingLeft).toBe(PLACED_SPACE)
  expect(nested.variableBindingScales.paddingLeft).toBe(0.5)
  expect(template.paddingLeft).toBe(10)

  const editor = createEditor({ graph })
  editor.updateVariableValue(PLACED_SPACE, modeOf(graph, nested, PLACED_SPACE), 16)

  expect(nested).toMatchObject({ paddingLeft: 8, width: 15.5 })
  expect(placed.width).toBe(35.5)
  expect(template.paddingLeft).toBe(10)
  editor.undo.undo()
  expect(nested.paddingLeft).toBe(6)

  const { inner } = await reopenLayer(graph, placed)
  expect(inner.paddingLeft).toBe(6)
  expect(inner.boundVariables).toHaveProperty('paddingLeft')
  expect(inner.variableBindingScales.paddingLeft).toBe(0.5)
})
