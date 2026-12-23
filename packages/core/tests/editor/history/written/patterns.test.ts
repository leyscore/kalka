import { describe, expect, test } from 'bun:test'

import { setupDrawing } from '#core-tests/helpers/drawn-page'

import type { SceneNode } from '@kalka/scene-graph'
import { parseColor } from '@kalka/scene-graph/color'

const DOTS =
  '<pattern id="dots" width="4" height="4" patternUnits="userSpaceOnUse"><circle r="1"/></pattern>'

function setup(inside: string) {
  const { editor, layer, edit } = setupDrawing(`${DOTS}${inside}`)
  const change = (name: string, changes: Partial<SceneNode>) =>
    edit(() => editor.updateNodeWithUndo(layer(name).id, changes, 'Edit'))
  return { editor, layer, change }
}

describe('the patterns of an SVG in a page', () => {
  test('are the fill or the stroke of what they paint', () => {
    const { layer } = setup(
      '<rect width="9" height="9" fill="url(#dots) red"/><circle r="4" fill="none" stroke="url(#dots)" stroke-width="2"/><text x="1" y="9" fill="url(#dots)">Words</text>'
    )
    const pattern = { type: 'PATTERN', patternElement: 'dots', visible: true }
    expect(layer('rect').fills).toMatchObject([pattern])
    expect(layer('circle').strokes).toMatchObject([{ ...pattern, weight: 2 }])
    expect(layer('Words').fills).toMatchObject([pattern])
  })

  test('fade, hide, come back and give way to a color', () => {
    const { layer, change } = setup('<rect width="9" height="9" fill="url(#dots)"/>')
    const [fill] = layer('rect').fills
    expect(change('rect', { fills: [{ ...fill, opacity: 0.5 }] })).toContain(
      'fill="url(#dots)" fill-opacity="0.5"/>'
    )
    expect(change('rect', { fills: [{ ...fill, visible: false }] })).toContain('fill="none"')
    expect(change('rect', { fills: [fill] })).toContain('fill="url(#dots)"')
    const red = { ...fill, type: 'SOLID', color: parseColor('red') } as const
    expect(change('rect', { fills: [red] })).toContain('fill="#FF0000"')
  })
})
