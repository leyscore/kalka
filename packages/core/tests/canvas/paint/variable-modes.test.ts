import { expect, test } from 'bun:test'

import { BLUE, GREEN, RED, solid, withStage } from '#core-tests/helpers/canvas/stage'

test('a layer is painted in the mode of the nearest frame that picks one', async () => {
  await withStage((stage) => {
    const { graph } = stage
    const describe = { description: '', hiddenFromPublishing: false }
    graph.addCollection({
      id: 'season',
      name: 'Season',
      modes: ['summer', 'winter'].map((modeId) => ({ modeId, name: modeId })),
      defaultModeId: 'summer',
      variableIds: []
    })
    graph.addVariable({
      ...describe,
      id: 'leaf',
      name: 'Leaf',
      type: 'COLOR',
      collectionId: 'season',
      valuesByMode: { summer: GREEN, winter: BLUE }
    })
    /** A square filled with the variable, whose own color is red, in a row of them. */
    const square = (x: number, parentId?: string) =>
      stage.add(
        'RECTANGLE',
        {
          x,
          width: 20,
          height: 20,
          fills: [solid(RED)],
          boundVariables: { 'fills/0/color': 'leaf' }
        },
        parentId
      )
    const box = { width: 40, height: 20, fills: [] }
    const winter = stage.add('FRAME', { ...box, x: 40, variableModes: { season: 'winter' } })
    const summer = stage.add(
      'FRAME',
      { ...box, x: 20, width: 20, variableModes: { season: 'summer' } },
      winter.id
    )
    square(0)
    square(0, winter.id)
    square(0, summer.id)

    const drawing = stage.draw()
    const rgb = (x: number) => drawing.at(x, 10).slice(0, 3)
    expect([10, 50, 70].map(rgb)).toEqual([
      [0, 255, 0],
      [0, 0, 255],
      [0, 255, 0]
    ])
  })
})
