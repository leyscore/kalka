import { describe, expect, test } from 'bun:test'

import { drawnStage } from '#core-tests/helpers/canvas/editor'
import { paintOf } from '#core-tests/helpers/sketch'
import { at, box, frame, type Drawing } from '#core-tests/helpers/stage'

import { BLACK } from '@kalka/core/constants'
import type { SceneNode } from '@kalka/scene-graph'

const filled = (name: string, look: Partial<SceneNode>) =>
  box(name, { fills: [paintOf(BLACK)], ...look })

async function pointer(...drawings: Drawing[]) {
  const drawn = await drawnStage(...drawings)
  const { editor, selected } = drawn
  return {
    ...drawn,
    under: (x: number, y: number, deep?: boolean) => editor.hitTestAtPoint(x, y, deep)?.name,
    press: (x: number, y: number) => {
      editor.selectAtPoint(x, y)
      return selected()
    }
  }
}

describe('the layer under the pointer', () => {
  test('is found inside a frame that was entered, wherever that frame is', async () => {
    const { editor, id, under } = await pointer(
      frame('Card', at(100, 100, 200, 200), filled('Tag', at(20, 20, 40, 40)))
    )
    editor.state.enteredContainerId = id('Card')
    expect(under(130, 130)).toBe('Tag')
    expect(under(30, 30)).not.toBe('Tag')
  })

  // As in Figma desktop, which selects a locked layer from the layers panel only.
  test('is the one below a locked layer, unless the locked one is already selected', async () => {
    const { select, under, press } = await pointer(
      filled('Below', at(0, 0, 100, 100)),
      filled('Locked', { ...at(0, 0, 100, 100), locked: true })
    )
    expect([under(50, 50), under(50, 50, true)]).toEqual(['Below', 'Below'])
    expect(press(50, 50)).toEqual(['Below'])
    select('Locked')
    expect(press(50, 50)).toEqual(['Locked'])
  })
})
