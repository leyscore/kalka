import { SceneGraph, type Variable, type VariableCollection } from '@kalka/scene-graph'
import { parseColor } from '@kalka/scene-graph/color'

type Collection = Omit<VariableCollection, 'defaultModeId' | 'variableIds'>
type Token = Pick<Variable, 'id' | 'name' | 'type' | 'valuesByMode'> & Partial<Variable>

const alias = (aliasId: string) => ({ aliasId })
const swatch = (id: string, name: string, hex: string): Token => ({
  id,
  name,
  type: 'COLOR',
  valuesByMode: { base: parseColor(hex) }
})

/** A small design system that has some of everything the panel shows. */
const SYSTEM: Array<[Collection, Token[]]> = [
  [
    {
      id: 'theme',
      name: 'Theme',
      modes: [
        { modeId: 'light', name: 'Light' },
        { modeId: 'dark', name: 'Dark' },
        { modeId: 'contrast', name: 'Contrast', condition: '@media (prefers-contrast: more)' }
      ]
    },
    [
      {
        id: 'primary',
        name: 'Brand/Primary',
        type: 'COLOR',
        valuesByMode: {
          light: alias('blue-500'),
          dark: alias('blue-300'),
          contrast: alias('blue-700')
        },
        scopes: ['ALL_FILLS'],
        description: 'Buttons, links, and focus rings.'
      },
      {
        id: 'surface',
        name: 'Surface/Base',
        type: 'COLOR',
        valuesByMode: {
          light: parseColor('#FFFFFF'),
          dark: parseColor('#111827'),
          contrast: parseColor('#FFFFFF')
        }
      },
      {
        id: 'ink',
        name: 'Surface/Ink',
        type: 'COLOR',
        valuesByMode: {
          light: alias('gray-900'),
          dark: alias('gray-50'),
          contrast: parseColor('#000000')
        }
      }
    ]
  ],
  [
    { id: 'primitives', name: 'Primitives', modes: [{ modeId: 'base', name: 'Base' }] },
    [
      swatch('blue-300', 'Blue/300', '#94C4FC'),
      swatch('blue-500', 'Blue/500', '#3B82F5'),
      swatch('blue-700', 'Blue/700', '#1D4ED8'),
      swatch('gray-50', 'Gray/50', '#F9FAFB'),
      swatch('gray-900', 'Gray/900', '#111827')
    ]
  ],
  [
    {
      id: 'space',
      name: 'Space',
      modes: [
        { modeId: 'comfortable', name: 'Comfortable' },
        { modeId: 'compact', name: 'Compact', condition: '@media (max-width: 640px)' }
      ]
    },
    [
      {
        id: 'gutter',
        name: 'Gutter',
        type: 'FLOAT',
        valuesByMode: { comfortable: 24, compact: 16 },
        unit: 'rem',
        scopes: ['GAP']
      },
      {
        id: 'page',
        name: 'Page/Inline',
        type: 'FLOAT',
        valuesByMode: { comfortable: 32, compact: 16 },
        scopes: ['WIDTH_HEIGHT'],
        expressions: { comfortable: { css: 'clamp(1rem, 4vw, 2rem)', resolved: 32 } }
      },
      {
        id: 'radius',
        name: 'Radius/Card',
        type: 'FLOAT',
        valuesByMode: { comfortable: 12, compact: 8 },
        scopes: ['CORNER_RADIUS']
      },
      {
        id: 'duration',
        name: 'Motion/Fast',
        type: 'FLOAT',
        valuesByMode: { comfortable: 150, compact: 150 },
        unit: 'ms'
      },
      {
        id: 'font',
        name: 'Font/Sans',
        type: 'STRING',
        valuesByMode: {
          comfortable: 'Inter, system-ui, sans-serif',
          compact: 'Inter, system-ui, sans-serif'
        },
        scopes: ['FONT_FAMILY']
      }
    ]
  ]
]

export function designSystemGraph(): SceneGraph {
  const graph = new SceneGraph()
  // Copies, since the document edits what it is given and every story starts anew.
  const system = structuredClone(SYSTEM)
  for (const [collection] of system)
    graph.addCollection({
      ...collection,
      defaultModeId: collection.modes[0].modeId,
      variableIds: []
    })
  for (const [{ id: collectionId }, tokens] of system)
    for (const token of tokens)
      graph.addVariable({ collectionId, description: '', hiddenFromPublishing: false, ...token })
  return graph
}
