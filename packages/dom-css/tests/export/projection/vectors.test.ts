import { expect, test } from 'bun:test'

import { at, frame, size, solid, star } from '#dom-css-tests/drawing'
import { exported } from '#dom-css-tests/export/exported'
import { sceneNodesToTailwindJSX } from '#dom-css/export/index'
import type { VectorElementRenderer } from '#dom-css/export/projection'

const card = frame(
  'Card',
  size(100, 100),
  star('Star', { ...at(10, 20, 40, 40), rotation: 15, opacity: 0.5, fills: [solid(1, 0, 0)] })
)

/** Stands in for the SVG export of the engine: one line, whatever the layer. */
const vectorElement: VectorElementRenderer = (_, { width, height }) => {
  const path = { d: 'M0 0L40 40', 'fill-rule': 'evenodd' }
  const children = [{ type: 'element' as const, tagName: 'path', attrs: path, children: [] }]
  const attrs = { viewBox: `0 0 ${width} ${height}` }
  return { type: 'element', tagName: 'svg', attrs, inlineStyle: { overflow: 'visible' }, children }
}

test('a shape is the SVG that the caller draws, with the box of the layer', () => {
  const drawn = exported(card, { vectorElement }).at('Star')
  expect(drawn).toMatchObject({
    tagName: 'svg',
    children: [{ tagName: 'path', attrs: { d: 'M0 0L40 40' } }],
    inlineStyle: {
      overflow: 'visible',
      position: 'absolute',
      left: '10px',
      top: '20px',
      width: '40px',
      height: '40px',
      opacity: '0.5',
      transform: 'rotate(15deg)'
    }
  })
  // The path has the color. A background would paint the box around the star.
  expect(Object.keys(drawn.inlineStyle ?? {}).join(' ')).not.toContain('background')
})

test('a shape is a box when the caller draws none', () => {
  expect(exported(card).at('Star').tagName).toBe('div')
})

test('React has its own names for the attributes of SVG', () => {
  const { graph, node } = exported(card)
  const code = sceneNodesToTailwindJSX(graph, [node.id], { vectorElement })
  expect(code).toContain('fillRule="evenodd"')
  expect(code).not.toContain('fill-rule')
})
