import { mapValues } from 'es-toolkit/object'

import type { SnappingPreferences } from '@kalka/core/editor'

import { APP_MENU_ITEMS } from '@/app/shell/menu/schema'
import { viewOptionChecked, type ViewOptionsState } from '@/app/shell/menu/view-actions'

/** What the menu's check items show. */
export interface MenuCheckSource {
  state: ViewOptionsState & {
    autosaveEnabled: boolean
    showRulers: boolean
    showRemoteCursors: boolean
    snappingPreferences: SnappingPreferences
    showPixelGrid?: boolean
    showLayoutGrids?: boolean
    showScreenArrows?: boolean
    documentColorSpace?: string
    keepToolSelected?: boolean
    renameDuplicates?: boolean
  }
  theme: string
  designIssuesOnCanvas: boolean
}

type MenuCheck = (source: MenuCheckSource) => boolean

const colorProfile =
  (space: string): MenuCheck =>
  ({ state }) =>
    state.documentColorSpace === space
const theme =
  (name: string): MenuCheck =>
  (source) =>
    source.theme === name
const snapping =
  (target: keyof SnappingPreferences): MenuCheck =>
  ({ state }) =>
    state.snappingPreferences[target]

/** When each check item is ticked. The grids and the arrows show unless turned off; the rest are off until on. */
const MENU_CHECKS: Partial<Record<string, MenuCheck>> = {
  autosave: ({ state }) => state.autosaveEnabled,
  'color-profile-srgb': colorProfile('srgb'),
  'color-profile-p3': colorProfile('display-p3'),
  'view-rulers': ({ state }) => state.showRulers,
  'view-pixel-grid': ({ state }) => state.showPixelGrid ?? true,
  'view-layout-grids': ({ state }) => state.showLayoutGrids ?? true,
  'view-screen-arrows': ({ state }) => state.showScreenArrows ?? true,
  'view-multiplayer-cursors': ({ state }) => state.showRemoteCursors,
  'view-design-issues': (source) => source.designIssuesOnCanvas,
  'theme-light': theme('light'),
  'theme-dark': theme('dark'),
  'theme-auto': theme('auto'),
  'snap-geometry': snapping('geometry'),
  'snap-objects': snapping('objects'),
  'snap-pixel-grid': snapping('pixelGrid'),
  'keep-tool-selected': ({ state }) => state.keepToolSelected ?? false,
  'rename-duplicated-layers': ({ state }) => state.renameDuplicates ?? false
}

/** Whether a check item of the app menu is ticked; undefined for an item that is not one. */
export function appMenuChecked(id: string, source: MenuCheckSource): boolean | undefined {
  return MENU_CHECKS[id]?.(source) ?? viewOptionChecked(id, source.state)
}

const CHECK_ITEMS = Object.fromEntries([...APP_MENU_ITEMS].filter(([, entry]) => entry.checkbox))

/** Every check item's state, for the native menu to show. */
export function menuChecks(source: MenuCheckSource): Record<string, boolean> {
  return mapValues(CHECK_ITEMS, ({ id }) => appMenuChecked(id, source) ?? false)
}

/** The items whose state differs from what the native menu was last told. */
export function changedChecks(
  next: Record<string, boolean>,
  shown: Record<string, boolean> = {}
): [string, boolean][] {
  return Object.entries(next).filter(([id, checked]) => shown[id] !== checked)
}
