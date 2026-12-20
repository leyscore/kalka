import { useLocalStorage } from '@vueuse/core'
import * as v from 'valibot'
import { computed, toRaw } from 'vue'

import type { Rect } from '@kalka/scene-graph/primitives'

/** The edge of the canvas the desktop toolbar sits on. */
export const TOOLBAR_EDGES = ['bottom', 'top', 'left', 'right'] as const
export type ToolbarEdge = (typeof TOOLBAR_EDGES)[number]

/** Where a side panel is: in its column beside the canvas, as a card over it, or out of sight. */
export const PANEL_PLACEMENTS = ['docked', 'floating', 'hidden'] as const
export type PanelPlacement = (typeof PANEL_PLACEMENTS)[number]

export type WorkspaceSide = 'left' | 'right'

/**
 * A floating panel's box in CSS pixels: `x` from the canvas area's edge on the panel's own side
 * (the left edge for the left panel, the right edge for the right one), `y` from its top.
 */
export type FloatingBox = Rect

export interface WorkspaceLayout {
  toolbar: ToolbarEdge
  left: PanelPlacement
  right: PanelPlacement
  leftBox: FloatingBox
  rightBox: FloatingBox
  /** The canvas fills the window and the rest of the editor floats over it in islands. */
  islands: boolean
  /** In islands, the properties stay open without a selection. */
  propertiesPinned: boolean
}

const STORAGE_KEY = 'kalka:workspace-layout'

/** The smallest a floating panel gets, so its header and a few rows stay usable. */
export const FLOATING_PANEL_MIN = { width: 220, height: 200 } as const

const DEFAULT_LAYOUT: WorkspaceLayout = {
  toolbar: 'bottom',
  left: 'docked',
  right: 'docked',
  leftBox: { x: 12, y: 12, width: 260, height: 460 },
  rightBox: { x: 12, y: 12, width: 272, height: 560 },
  islands: false,
  propertiesPinned: false
}

const boxSchema = (fallback: FloatingBox) =>
  v.fallback(
    v.object({
      x: v.pipe(v.number(), v.finite()),
      y: v.pipe(v.number(), v.finite()),
      width: v.pipe(v.number(), v.finite(), v.minValue(FLOATING_PANEL_MIN.width)),
      height: v.pipe(v.number(), v.finite(), v.minValue(FLOATING_PANEL_MIN.height))
    }),
    () => ({ ...fallback })
  )

const layoutSchema = v.fallback(
  v.object({
    toolbar: v.fallback(v.picklist(TOOLBAR_EDGES), DEFAULT_LAYOUT.toolbar),
    left: v.fallback(v.picklist(PANEL_PLACEMENTS), DEFAULT_LAYOUT.left),
    right: v.fallback(v.picklist(PANEL_PLACEMENTS), DEFAULT_LAYOUT.right),
    leftBox: boxSchema(DEFAULT_LAYOUT.leftBox),
    rightBox: boxSchema(DEFAULT_LAYOUT.rightBox),
    islands: v.fallback(v.boolean(), DEFAULT_LAYOUT.islands),
    propertiesPinned: v.fallback(v.boolean(), DEFAULT_LAYOUT.propertiesPinned)
  }),
  () => structuredClone(DEFAULT_LAYOUT)
)

const StoredJSON = v.pipe(v.string(), v.parseJson())

/** Reads a stored layout, keeping every valid field and defaulting the rest. */
export function parseWorkspaceLayout(value: unknown): WorkspaceLayout {
  return v.parse(layoutSchema, value)
}

/**
 * How this person arranged the editor around the canvas, the same in every document and window.
 * Every read goes through the schema, values another window writes included.
 */
export const workspaceLayout = useLocalStorage<WorkspaceLayout>(
  STORAGE_KEY,
  structuredClone(DEFAULT_LAYOUT),
  {
    serializer: {
      read: (raw) => {
        const parsed = v.safeParse(StoredJSON, raw)
        return parseWorkspaceLayout(parsed.success ? parsed.output : undefined)
      },
      write: (value) => JSON.stringify(value)
    }
  }
)

function editLayout(edit: (draft: WorkspaceLayout) => void): void {
  const draft = parseWorkspaceLayout(toRaw(workspaceLayout.value))
  edit(draft)
  workspaceLayout.value = draft
}

export const toolbarEdge = computed(() => workspaceLayout.value.toolbar)

export function setToolbarEdge(edge: ToolbarEdge): void {
  editLayout((draft) => {
    draft.toolbar = edge
  })
}

export function panelPlacement(side: WorkspaceSide): PanelPlacement {
  return workspaceLayout.value[side]
}

export function setPanelPlacement(side: WorkspaceSide, placement: PanelPlacement): void {
  editLayout((draft) => {
    draft[side] = placement
  })
}

/** Hides a shown panel, and brings a hidden one back in its column. */
export function togglePanel(side: WorkspaceSide): void {
  setPanelPlacement(side, panelPlacement(side) === 'hidden' ? 'docked' : 'hidden')
}

export function floatingBox(side: WorkspaceSide): FloatingBox {
  return side === 'left' ? workspaceLayout.value.leftBox : workspaceLayout.value.rightBox
}

export function setFloatingBox(side: WorkspaceSide, box: FloatingBox): void {
  editLayout((draft) => {
    const next = {
      ...box,
      width: Math.max(FLOATING_PANEL_MIN.width, Math.round(box.width)),
      height: Math.max(FLOATING_PANEL_MIN.height, Math.round(box.height))
    }
    if (side === 'left') draft.leftBox = next
    else draft.rightBox = next
  })
}

export const islandsOn = computed(() => workspaceLayout.value.islands)

export function setIslands(on: boolean): void {
  editLayout((draft) => {
    draft.islands = on
  })
}

export function toggleIslands(): void {
  setIslands(!workspaceLayout.value.islands)
}

export const propertiesPinned = computed(() => workspaceLayout.value.propertiesPinned)

export function setPropertiesPinned(pinned: boolean): void {
  editLayout((draft) => {
    draft.propertiesPinned = pinned
  })
}

/** Puts the toolbar back at the bottom and both panels back in their columns. */
export function resetWorkspaceLayout(): void {
  workspaceLayout.value = structuredClone(DEFAULT_LAYOUT)
}
