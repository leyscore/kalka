import type { ColorVision, OutlineMode, PixelPreview } from '@kalka/core/canvas'

/** The view state that the outline, pixel preview and color blindness options set. */
export interface ViewOptionsState {
  outlineMode?: OutlineMode | null
  outlineHiddenLayers?: boolean
  outlineObjectBounds?: boolean
  showMaskOutlines?: boolean
  showFrameOutlines?: boolean
  pixelPreview?: PixelPreview | null
  colorVision?: ColorVision | null
}

interface ViewOptionsStore {
  state: ViewOptionsState
  requestRepaint(): void
}

type ViewOption = {
  checked(state: ViewOptionsState): boolean
  set(state: ViewOptionsState, value: boolean): void
}

function outlineMode(mode: OutlineMode): ViewOption {
  return {
    checked: (state) => state.outlineMode === mode,
    set: (state, value) => {
      if (value) state.outlineMode = mode
      else if (state.outlineMode === mode) state.outlineMode = null
    }
  }
}

/** One of several choices, one of which is off (`null`); choosing another is the only way out. */
function choice<Key extends 'colorVision' | 'pixelPreview'>(
  key: Key,
  chosen: NonNullable<ViewOptionsState[Key]> | null
): ViewOption {
  return {
    checked: (state) => (state[key] ?? null) === chosen,
    set: (state: ViewOptionsState, value) => {
      if (value) state[key] = chosen
    }
  }
}

function flag(
  key: 'outlineHiddenLayers' | 'outlineObjectBounds' | 'showMaskOutlines' | 'showFrameOutlines'
): ViewOption {
  return {
    checked: (state) => state[key] === true,
    set: (state, value) => {
      state[key] = value
    }
  }
}

/** The View menu's outlines, pixel preview and color blindness, by menu item. */
const VIEW_OPTIONS: Record<string, ViewOption> = {
  'view-outlines-all': outlineMode('all'),
  'view-outlines-selection': outlineMode('selection'),
  'view-outlines-hidden': flag('outlineHiddenLayers'),
  'view-outlines-bounds': flag('outlineObjectBounds'),
  'view-mask-outlines': flag('showMaskOutlines'),
  'view-frame-outlines': flag('showFrameOutlines'),
  'view-pixel-preview-off': choice('pixelPreview', null),
  'view-pixel-preview-1x': choice('pixelPreview', '1x'),
  'view-pixel-preview-2x': choice('pixelPreview', '2x'),
  'view-color-vision-off': choice('colorVision', null),
  'view-color-vision-protanopia': choice('colorVision', 'protanopia'),
  'view-color-vision-deuteranopia': choice('colorVision', 'deuteranopia'),
  'view-color-vision-tritanopia': choice('colorVision', 'tritanopia'),
  'view-color-vision-achromatopsia': choice('colorVision', 'achromatopsia')
}

/** Whether a view option of the menu is on; undefined for an item that is not one. */
export function viewOptionChecked(id: string, state: ViewOptionsState): boolean | undefined {
  return VIEW_OPTIONS[id]?.checked(state)
}

/** Turns a view option of the menu on or off; undefined for an item that is not one. */
export function viewOptionSetter(
  id: string,
  store: ViewOptionsStore
): ((value: boolean) => void) | undefined {
  const option = VIEW_OPTIONS[id] as ViewOption | undefined
  if (!option) return undefined
  return (value) => {
    option.set(store.state, value)
    store.requestRepaint()
  }
}

/** Each view option's menu action, which toggles it. */
export function createViewMenuActions(store: ViewOptionsStore): Record<string, () => void> {
  return Object.fromEntries(
    Object.entries(VIEW_OPTIONS).map(([id, option]) => [
      id,
      () => viewOptionSetter(id, store)?.(!option.checked(store.state))
    ])
  )
}
