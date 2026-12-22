import type { Page } from '@playwright/test'

import type { RenderPlacementInput } from '@kalka/core/design-jsx'

import type * as PlacementBoard from './placement-board'

/** What is drawn where, in the document of `placement-board.ts`. */
type Drawing = (ids: { row: string; left: string; board: string }) => {
  placement: RenderPlacementInput
  jsx: string
}

const DRAWINGS = {
  /** Between the row's two shapes, taking the room that is left. */
  'nested-fill': ({ row }) => ({
    placement: { parent_id: row, insert_index: 1 },
    jsx: '<Frame name="Inserted" w="fill" h="fill" bg="#9747ff" rounded={8}/>'
  }),
  /** There too, where the row and the board grow with it. */
  'nested-hug': ({ row }) => ({
    placement: { parent_id: row, insert_index: 1 },
    jsx: '<Rect name="Inserted" w={140} h={100} bg="#9747ff" rounded={8}/>'
  }),
  'nested-replace': ({ left }) => ({
    placement: { replace_id: left },
    jsx: '<Frame name="Inserted" w="fill" h="fill" bg="#9747ff" rounded={8}/>'
  }),
  /** In place of the board, which gives its position. */
  'top-level-replace': ({ board }) => ({
    placement: { replace_id: board },
    jsx: '<Frame name="Replacement" x={999} y={888} w={220} h={140} bg="#9747ff" rounded={16}/>'
  }),
  /** Behind everything on the page. */
  'page-insertion': () => ({
    placement: { insert_index: 0, x: 20, y: 20 },
    jsx: '<Rect name="Behind board" w={220} h={140} bg="#ff9900" rounded={8}/>'
  }),
  /** Larger than the board, which is turned and clips it. */
  'rotated-clip': ({ row }) => ({
    placement: { parent_id: row, insert_index: 1 },
    jsx: '<Rect name="Overflowing" w={400} h={240} bg="#9747ff"/>'
  })
} satisfies Record<string, Drawing>

export type PlacementScenario = keyof typeof DRAWINGS

/** Makes the board that a scenario draws in, and gives what to draw and where. */
export async function setupPlacementScene(page: Page, scenario: PlacementScenario) {
  const ids = await page.evaluate(
    async (looks) => {
      const path = '/tests/helpers/chat/placement-board.ts'
      const { createPlacementBoard }: typeof PlacementBoard = await import(path)
      return createPlacementBoard(looks)
    },
    { hugs: scenario === 'nested-hug', isTurned: scenario === 'rotated-clip' }
  )
  return DRAWINGS[scenario](ids)
}
