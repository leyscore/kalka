import {
  type BaseProps,
  Component,
  ComponentSet,
  Ellipse,
  Instance,
  linearGradient,
  Rectangle,
  type TreeNode
} from '@kalka/design-jsx'
import type { SceneGraph } from '@kalka/scene-graph'

import {
  ACCENT,
  board,
  column,
  draw,
  INK,
  label,
  MUTED,
  note,
  property,
  row,
  specimen,
  SURFACE,
  text,
  TINT,
  title
} from './kit.ts'

const LINE = '#DCE3F5'

const BUTTON_LABEL = property('demo-button-label', 'Label', 'TEXT', 'Get started')
const BADGE_DOT = property('demo-badge-dot', 'Show dot', 'BOOLEAN', 'true')
const BADGE_LABEL = property('demo-badge-label', 'Label', 'TEXT', 'Live')
const CARD_TITLE = property('demo-card-title', 'Title', 'TEXT', 'Analytics overview')
const CARD_DESCRIPTION = property(
  'demo-card-description',
  'Description',
  'TEXT',
  'Track your key metrics and performance indicators in real time.'
)

const centered: BaseProps = { flex: 'row', justify: 'center', items: 'center' }
const outlined: BaseProps = { bg: SURFACE, stroke: LINE, strokeWidth: 1 }

/** Text that instances can change, in a layer named after its property. */
const editable = ({ definition, ref }: typeof BUTTON_LABEL, size: number, props: BaseProps) =>
  text(definition.defaultValue, size, { name: definition.name, propertyRefs: [ref], ...props })

const buttonVariant = (name: string, color: string, look: BaseProps) =>
  Component({
    ...centered,
    ...look,
    name: `Variant=${name}`,
    properties: [BUTTON_LABEL.definition],
    px: 20,
    py: 10,
    rounded: 8,
    children: [editable(BUTTON_LABEL, 14, { weight: 600, color })]
  })

/** A main component of the page: what it is called there, and what it is. */
interface Source {
  name: string
  hint: string
  component: TreeNode
}

const CONTROLS: Source[] = [
  {
    name: 'Button variants',
    hint: 'Two variants of one set.',
    component: ComponentSet({
      name: 'Button',
      flex: 'row',
      w: 'hug',
      h: 'hug',
      gap: 16,
      children: [
        buttonVariant('Primary', SURFACE, { bg: ACCENT }),
        buttonVariant('Secondary', INK, outlined)
      ]
    })
  },
  {
    name: 'Avatar',
    hint: 'Gradient identity mark.',
    component: Component({
      ...centered,
      name: 'Avatar',
      w: 48,
      h: 48,
      rounded: 24,
      fills: [
        linearGradient([
          ['#7C3AED', 0],
          ['#3B82F6', 1]
        ])
      ]
    })
  },
  {
    name: 'Badge',
    hint: 'Label plus a toggleable dot.',
    component: Component({
      ...centered,
      name: 'Badge',
      properties: [BADGE_DOT.definition, BADGE_LABEL.definition],
      gap: 4,
      px: 8,
      py: 4,
      rounded: 12,
      bg: '#ECFDF5',
      children: [
        Ellipse({ name: 'Dot', w: 6, h: 6, bg: '#22C55E', propertyRefs: [BADGE_DOT.ref] }),
        editable(BADGE_LABEL, 12, { weight: 600, color: '#15803D' })
      ]
    })
  }
]

const SURFACES: Source[] = [
  {
    name: 'Tag',
    hint: 'Quiet category chip.',
    component: Component({
      ...centered,
      name: 'Tag',
      px: 12,
      py: 4,
      rounded: 14,
      bg: TINT,
      children: [text('Design', 12, { weight: 500, color: ACCENT })]
    })
  },
  {
    name: 'Card',
    hint: 'Titled surface with progress.',
    component: Component({
      ...outlined,
      name: 'Card',
      properties: [CARD_TITLE.definition, CARD_DESCRIPTION.definition],
      flex: 'col',
      w: 280,
      h: 'hug',
      p: 20,
      gap: 8,
      rounded: 12,
      children: [
        editable(CARD_TITLE, 16, { w: 'fill', weight: 600 }),
        editable(CARD_DESCRIPTION, 13, { w: 'fill', lineHeight: 18, color: MUTED }),
        Rectangle({ name: 'Progress track', w: 'fill', h: 8, rounded: 4, bg: '#EEF0F6' }),
        Rectangle({
          name: 'Progress',
          w: 168,
          h: 8,
          rounded: 4,
          fills: [
            linearGradient([
              ['#3B82F6', 0],
              ['#14B8A6', 1]
            ])
          ]
        })
      ]
    })
  },
  {
    name: 'Input',
    hint: 'Search field with placeholder.',
    component: Component({
      ...outlined,
      name: 'Input',
      flex: 'row',
      w: 240,
      px: 12,
      py: 10,
      rounded: 8,
      items: 'center',
      children: [text('Search…', 14, { name: 'Placeholder', w: 'fill', color: MUTED })]
    })
  }
]

/** What the page shows of the components: a caption, and the texts that an instance changes. */
interface Example {
  caption: string
  source: string
  variant?: number
  texts?: Array<[property: typeof BUTTON_LABEL, value: string]>
}

const EXAMPLES: Record<string, Record<string, Example>> = {
  '01 / ACTIONS · ONE BUTTON, TWO VARIANTS': {
    Primary: {
      caption: 'Filled with the accent variable.',
      source: 'Button variants',
      variant: 0
    },
    Secondary: {
      caption: 'Outline treatment for lower emphasis.',
      source: 'Button variants',
      variant: 1,
      texts: [[BUTTON_LABEL, 'Cancel']]
    }
  },
  '02 / IDENTITY · AVATAR, BADGE, TAG': {
    Avatar: { caption: 'Gradient identity mark.', source: 'Avatar' },
    Badge: {
      caption: 'Status label with a live dot.',
      source: 'Badge',
      texts: [[BADGE_LABEL, 'Live']]
    },
    Tag: { caption: 'Quiet category chip.', source: 'Tag' }
  },
  '03 / SURFACES · CARD AND INPUT': {
    Card: {
      caption: 'Titled surface with a progress bar.',
      source: 'Card',
      texts: [
        [CARD_TITLE, 'Analytics overview'],
        [CARD_DESCRIPTION, 'Every value here is a component property.']
      ]
    },
    Input: { caption: 'Search field with a placeholder.', source: 'Input' }
  }
}

const SOURCES = '04 / SOURCES · EDIT THESE TO UPDATE EVERY EXAMPLE'

/** Draws main components in a row of tiles, and returns their ids by name. */
async function drawSources(graph: SceneGraph, parentId: string, name: string, sources: Source[]) {
  const tiles = await draw(graph, parentId, row(name, { gap: 24, items: 'start' }))
  const ids: Array<[name: string, id: string]> = []
  for (const source of sources) {
    const look: BaseProps = { p: 20, gap: 12, items: 'center', rounded: 12, bg: TINT }
    const artwork = row(`${source.name} / source`, { ...centered, p: 16 }, [source.component])
    const tile = await draw(
      graph,
      tiles.id,
      column(source.name, look, [artwork, label(source.hint)])
    )
    const [drawn] = graph.getChildren(tile.childIds[0])
    ids.push([source.name, drawn.id])
  }
  return ids
}

/** Instances in a few contexts, then the components that they follow. */
export async function drawComponents(graph: SceneGraph, pageId: string) {
  // An instance needs its component, which comes below it: examples wait for the sources.
  const root = await draw(
    graph,
    pageId,
    board('Components', [title('One library. Every screen stays in sync.')])
  )
  const rows: Array<[rowId: string, examples: Record<string, Example>]> = []
  for (const [heading, examples] of Object.entries(EXAMPLES)) {
    const group = await draw(graph, root.id, column(heading, { gap: 16 }, [label(heading)]))
    const linked = await draw(graph, group.id, row('Linked instances', { gap: 24 }))
    rows.push([linked.id, examples])
  }

  const sources = await draw(graph, root.id, column(SOURCES, { gap: 16 }, [label(SOURCES)]))
  const ids = new Map([
    ...(await drawSources(graph, sources.id, 'Component sources / controls', CONTROLS)),
    ...(await drawSources(graph, sources.id, 'Component sources / identity and surfaces', SURFACES))
  ])

  for (const [rowId, examples] of rows)
    for (const [name, { caption, source, variant, texts }] of Object.entries(examples)) {
      const component = ids.get(source)
      if (!component) throw new Error(`${name} shows an unknown component: ${source}`)
      const of = variant === undefined ? component : graph.getChildren(component)[variant].id
      const properties =
        texts && Object.fromEntries(texts.map(([{ definition }, value]) => [definition.id, value]))
      const panel: BaseProps = { p: 24, items: 'center' }
      await draw(graph, rowId, specimen(name, caption, panel, [Instance({ of, properties })]))
    }
  await draw(
    graph,
    root.id,
    note(
      'Edit any source below and every linked instance above updates. Text and visibility stay editable per instance.'
    )
  )
  return root
}
