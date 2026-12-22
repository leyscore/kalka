import { expect, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

/** All the fields that move or size layers, by what they are about. */
const LAYOUT_FIELDS = {
  place: 'x y width height rotation flipX flipY horizontalConstraint verticalConstraint',
  limits: 'minWidth maxWidth minHeight maxHeight',
  stack: 'layoutMode layoutDirection layoutWrap itemSpacing counterAxisSpacing',
  padding: 'paddingTop paddingRight paddingBottom paddingLeft',
  alignment: 'primaryAxisAlign counterAxisAlign counterAxisAlignContent',
  sizing: 'primaryAxisSizing counterAxisSizing strokesIncludedInLayout',
  child: 'layoutPositioning layoutGrow layoutAlignSelf gridPosition gridChildHorizontalAlign',
  grid: 'gridTemplateColumns gridTemplateRows gridColumnGap gridRowGap'
}

test('these fields change the layout, and no other', () => {
  const expected = Object.values(LAYOUT_FIELDS).flatMap((fields) => fields.split(' '))
  expect([...SceneGraph.LAYOUT_AFFECTING_KEYS].toSorted()).toEqual(expected.toSorted())
})
