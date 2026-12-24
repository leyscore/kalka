import type { Page } from '@playwright/test'

import type { RenderPlacementInput } from '@kalka/core/design-jsx'
import type { Fill } from '@kalka/scene-graph'

import { AgentCanvas } from '#tests/helpers/chat/agent-canvas'

interface Proposal {
  jsx: string
  placement: RenderPlacementInput
}

interface Scene {
  /** What to draw, given the scene's layers it may go into or replace. */
  propose: (layers: { board: string; row: string; left: string }) => Proposal
  /** The board and its row are as large as what they hold. */
  hug?: boolean
  /** The board is turned, and cuts what runs over its edges. */
  turned?: boolean
}

const purple = (tag: string) => `${tag} bg="#9747ff"`

/** Where an agent may draw into a board that holds a row of two boxes, partly under another. */
export const PLACEMENT_SCENES = {
  'nested-fill': {
    propose: ({ row }) => ({
      placement: { parent_id: row, insert_index: 1 },
      jsx: `<${purple('Frame name="Inserted" w="fill" h="fill"')} rounded={8}/>`
    })
  },
  'nested-hug': {
    hug: true,
    propose: ({ row }) => ({
      placement: { parent_id: row, insert_index: 1 },
      jsx: `<${purple('Rect name="Inserted" w={140} h={100}')} rounded={8}/>`
    })
  },
  'nested-replace': {
    propose: ({ left }) => ({
      placement: { replace_id: left },
      jsx: `<${purple('Frame name="Inserted" w="fill" h="fill"')} rounded={8}/>`
    })
  },
  // It takes the board's place, wherever its own source would put it.
  'top-level-replace': {
    propose: ({ board }) => ({
      placement: { replace_id: board },
      jsx: `<${purple('Frame name="Replacement" x={999} y={888} w={220} h={140}')} rounded={16}/>`
    })
  },
  'page-insertion': {
    propose: () => ({
      placement: { insert_index: 0, x: 20, y: 20 },
      jsx: '<Rect name="Behind board" w={220} h={140} bg="#ff9900" rounded={8}/>'
    })
  },
  'rotated-clip': {
    turned: true,
    propose: ({ row }) => ({
      placement: { parent_id: row, insert_index: 1 },
      jsx: `<${purple('Rect name="Overflowing" w={400} h={240}')}/>`
    })
  }
} satisfies Record<string, Scene>

export type PlacementScene = keyof typeof PLACEMENT_SCENES

/** Lays the scene out in the document, and gives what the agent is to draw in it. */
export async function setPlacementScene(page: Page, name: PlacementScene): Promise<Proposal> {
  const { propose, hug = false, turned = false }: Scene = PLACEMENT_SCENES[name]
  const store = await new AgentCanvas(page).store()
  const layers = await store.evaluate(
    (editor, { sizing, angle, clipped }) => {
      const { graph, state } = editor
      const painted = (r: number, g: number, b: number): { fills: Fill[] } => ({
        fills: [{ type: 'SOLID', color: { r, g, b, a: 1 }, opacity: 1, visible: true }]
      })
      const stack = (layoutMode: 'HORIZONTAL' | 'VERTICAL', padding: number) => ({
        layoutMode,
        primaryAxisSizing: sizing,
        counterAxisSizing: sizing,
        paddingTop: padding,
        paddingRight: padding,
        paddingBottom: padding,
        paddingLeft: padding
      })
      const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height })

      const board = graph.createNode('FRAME', state.currentPageId, {
        name: 'Board',
        ...box(60, 70, 420, 260),
        ...stack('VERTICAL', 20),
        ...painted(0.12, 0.14, 0.2),
        cornerRadius: 16,
        rotation: angle,
        clipsContent: clipped
      })
      const row = graph.createNode('FRAME', board.id, {
        name: 'Row',
        ...box(0, 0, 380, 160),
        ...stack('HORIZONTAL', 12),
        ...painted(0.85, 0.87, 0.92),
        itemSpacing: 12,
        layoutAlignSelf: sizing === 'HUG' ? 'AUTO' : 'STRETCH'
      })
      const inRow = (label: string, props: object) =>
        graph.createNode('RECTANGLE', row.id, { name: label, ...props })
      const left = inRow('Left', { ...box(0, 0, 44, 56), ...painted(0.93, 0.3, 0.3) })
      inRow('Right', { ...box(0, 0, 66, 84), ...painted(0.2, 0.45, 0.94) })
      graph.createNode('RECTANGLE', state.currentPageId, {
        name: 'Foreground sibling',
        ...box(230, 150, 100, 110),
        ...painted(0.1, 0.75, 0.6),
        cornerRadius: 10
      })
      editor.runLayoutForNode(board.id)
      editor.requestRender()
      return { board: board.id, row: row.id, left: left.id }
    },
    { sizing: hug ? ('HUG' as const) : ('FIXED' as const), angle: turned ? 12 : 0, clipped: turned }
  )
  return propose(layers)
}
