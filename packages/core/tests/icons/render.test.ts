import { describe, expect, test } from 'bun:test'

import { exported } from '#core-tests/helpers/canvas/exported'
import { withStage } from '#core-tests/helpers/canvas/stage'
import { PlacedIcon } from '#core-tests/helpers/icon'

import { readIcon, readIconTint } from '@kalka/scene-graph'
import { parseColor } from '@kalka/scene-graph/color'

import { iconColor, placeIcon } from '#core/icons/render'
import { buildIconData } from '#core/icons/svg'

const RED = parseColor('#ff0000')
const BLUE = parseColor('#0000ff')
/** A square in the color of the icon, and one that is always red. */
const SQUARES =
  '<path fill="currentColor" d="M0 0h12v12H0z"/><path fill="#ff0000" d="M12 12h12v12H12z"/>'
const CHECK =
  '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="m5 13l4 4L19 7"/>'

const colorsOf = (icon: PlacedIcon) => icon.paths.map(({ fills }) => fills[0].color)

describe('the color of an icon', () => {
  test('changes only the paths its set left without one', () => {
    const icon = PlacedIcon.of(SQUARES)
    expect(icon.paths.map(readIconTint)).toEqual([['fill'], []])

    icon.recolor(BLUE)
    expect(colorsOf(icon)).toEqual([BLUE, RED])
    expect(iconColor(icon.graph, icon.frame)).toEqual(BLUE)
  })

  test('stays, as do the frame and its size, when another icon takes its place', () => {
    const icon = PlacedIcon.of(SQUARES, { size: 32 })
    const { id } = icon.frame
    icon.recolor(BLUE)
    icon.swap('<path fill="currentColor" d="M0 0h24v24H0z"/>', 'square', 32)

    expect(icon.frame).toMatchObject({ id, width: 32, height: 32 })
    expect(readIcon(icon.frame)?.name).toBe('test:square')
    expect(colorsOf(icon)).toEqual([BLUE])
  })
})

describe('the name of an icon', () => {
  test('is still known in a saved document', async () => {
    const icon = PlacedIcon.of(SQUARES)
    expect(readIcon(icon.frame)?.name).toBe('test:icon')
    expect(readIcon((await icon.reopened()).frame)?.name).toBe('test:icon')
  })

  test('is not given to artwork that is in no set', () => {
    expect(readIcon(PlacedIcon.of(SQUARES, { named: false }).frame)).toBeNull()
  })
})

test('round ends and corners stay round in a saved document', async () => {
  const round = { cap: 'ROUND', join: 'ROUND' }
  const [check, ...others] = (await PlacedIcon.of(CHECK).reopened()).paths

  expect(others).toEqual([])
  expect(check).toMatchObject({ type: 'VECTOR', strokeCap: 'ROUND', strokeJoin: 'ROUND' })
  expect(check.strokes).toEqual([expect.objectContaining(round)])
})

test('an outline left open is filled with the closed ones of its path, holes included', async () => {
  // The outer square is never closed; the inner one turns the other way, which makes it a hole.
  const ring = '<path fill="currentColor" d="M0 0h24v24H0M6 6v12h12V6z"/>'
  const { width, drawing } = await withStage((stage) => {
    const icon = buildIconData(
      { body: ring, width: 24, height: 24 },
      { prefix: 'test', name: 'ring' },
      24
    )
    const frame = placeIcon(stage.graph, stage.pageId, icon, { size: 24, color: BLUE })
    return exported(stage, [frame], { trimTransparent: false })
  })

  expect(width).toBe(24)
  expect(drawing.alpha(3, 3)).toBe(255)
  expect(drawing.alpha(12, 12)).toBe(0)
})
