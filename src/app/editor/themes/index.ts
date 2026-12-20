import { converter } from 'culori'

import type { Editor } from '@kalka/core/editor'
import type { Color, Variable, VariableCollection } from '@kalka/scene-graph'
import { randomHex } from '@kalka/scene-graph/random'

const toOklch = converter('oklch')
const toRGB = converter('rgb')

const clamp = (value: number) => Math.min(1, Math.max(0, value))

/** Above this OKLCH chroma a color reads as a hue (a brand color) rather than a gray. */
const CHROMATIC = 0.06

/**
 * The color a dark theme uses for `color`. Grays mirror their lightness onto a dark scale, so a
 * white background turns near-black, a light border a dark one, and dark text light; colors with
 * a hue keep it, and their chroma, and only lighten a little when too dark to read on a dark
 * background. Opacity is kept.
 */
export function mirrorLightness(color: Color): Color {
  const oklch = toOklch({ mode: 'rgb', r: color.r, g: color.g, b: color.b })
  const chromatic = oklch.c >= CHROMATIC
  const lightness = chromatic ? Math.max(oklch.l, 0.6) : Math.min(0.97, 0.15 + (1 - oklch.l))
  const rgb = toRGB({ ...oklch, l: lightness })
  return { r: clamp(rgb.r), g: clamp(rgb.g), b: clamp(rgb.b), a: color.a }
}

/** A plain copy of `color`, which may come from a reactive form. */
function copyColor({ r, g, b, a }: Color): Color {
  return { r, g, b, a }
}

/** A named color of a theme, as the dialog edits it. */
export interface ThemeColor {
  /** The variable it sets; absent for a color the theme adds. */
  variableId?: string
  name: string
  color: Color
}

/** The colors a theme starts from in a document with none: the roles most interfaces need. */
export const STARTER_THEME_COLORS: readonly { name: string; hex: string }[] = [
  { name: 'Background', hex: '#ffffff' },
  { name: 'Surface', hex: '#f4f4f5' },
  { name: 'Text', hex: '#18181b' },
  { name: 'Muted text', hex: '#71717a' },
  { name: 'Primary', hex: '#2f5bea' },
  { name: 'Accent', hex: '#f97316' },
  { name: 'Border', hex: '#e4e4e7' }
]

/** Collections that hold color variables, the ones a theme can switch. */
export function themeCollections(editor: Editor): VariableCollection[] {
  return editor
    .getCollections()
    .filter((collection) =>
      editor.getVariablesForCollection(collection.id).some((variable) => variable.type === 'COLOR')
    )
}

/** The color variables of `collection`, as they look in `modeId`. */
export function themeColors(
  editor: Editor,
  collection: VariableCollection,
  modeId: string
): ThemeColor[] {
  return editor
    .getVariablesForCollection(collection.id)
    .filter((variable: Variable) => variable.type === 'COLOR')
    .flatMap((variable) => {
      const value = editor.graph.resolveVariable(variable.id, modeId)
      return isColor(value) ? [{ variableId: variable.id, name: variable.name, color: value }] : []
    })
}

function isColor(value: unknown): value is Color {
  return (
    typeof value === 'object' &&
    value !== null &&
    'r' in value &&
    'g' in value &&
    'b' in value &&
    'a' in value
  )
}

/**
 * Adds the theme `name` with `colors` to the collection `collectionId` and shows it, as one undo
 * step. Returns the new mode, or null.
 */
export function createTheme(
  editor: Editor,
  collectionId: string,
  name: string,
  colors: readonly ThemeColor[]
): string | null {
  if (!editor.getCollection(collectionId)) return null
  return editor.undo.runBatch('Create theme', () => {
    const modeId = editor.addMode(collectionId, name)
    if (!modeId) return null
    for (const entry of colors) {
      if (entry.variableId)
        editor.updateVariableValue(entry.variableId, modeId, copyColor(entry.color))
    }
    editor.setActiveMode(collectionId, modeId)
    return modeId
  })
}

/**
 * Starts the themes of a document that has none: a "Theme" collection with `colors` as the
 * theme `name` and a dark one drawn from them (`mirrorLightness`), as one undo step, showing the
 * first. Returns the new collection.
 */
export function createFirstTheme(
  editor: Editor,
  name: string,
  darkName: string,
  colors: readonly ThemeColor[]
): string {
  const collectionId = `col:${randomHex(8)}`
  const baseModeId = `mode:${randomHex(8)}`
  editor.undo.runBatch('Create theme', () => {
    editor.addCollection({
      id: collectionId,
      name: 'Theme',
      modes: [{ modeId: baseModeId, name }],
      defaultModeId: baseModeId,
      variableIds: []
    })
    const darkModeId = editor.addMode(collectionId, darkName)
    for (const entry of colors) {
      editor.addVariable({
        id: `var:${randomHex(8)}`,
        name: entry.name.trim() || 'Color',
        type: 'COLOR',
        collectionId,
        valuesByMode: {
          [baseModeId]: copyColor(entry.color),
          ...(darkModeId ? { [darkModeId]: mirrorLightness(entry.color) } : {})
        },
        description: '',
        hiddenFromPublishing: false
      })
    }
    editor.setActiveMode(collectionId, baseModeId)
  })
  return collectionId
}
