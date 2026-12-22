import { Component, Instance, Rectangle } from '@kalka/design-jsx'
import type { SceneGraph } from '@kalka/scene-graph'

import {
  ACCENT,
  column,
  draw,
  INK,
  label,
  MUTED,
  note,
  property,
  row,
  SURFACE,
  text,
  TINT,
  title
} from './kit.ts'
import { addVariables, color } from './variables.ts'

const SOURCE = '#9747FF'

const HEADLINE = property('announcement-title', 'Headline', 'TEXT', 'Open studio')
const DESCRIPTION = property(
  'announcement-description',
  'Description',
  'TEXT',
  'Bring a work in progress. Share an idea, ask a question, or spend an hour designing together.'
)
const DETAILS = property(
  'announcement-details',
  'Details',
  'TEXT',
  'SAMPLE EVENT · SATURDAY, 14:00 · ONLINE'
)
const SHOW_DETAILS = property('announcement-show-details', 'Show details', 'BOOLEAN', 'true')

function addTokens(graph: SceneGraph) {
  const modes = { default: 'Default' }
  const colors = addVariables(
    graph,
    'announcement-colors',
    'Announcement / Color',
    modes,
    'COLOR',
    {
      accent: ['announcement-accent', 'Accent', color(ACCENT)],
      surface: ['announcement-surface', 'Surface', color(TINT)],
      ink: ['announcement-ink', 'Text/Primary', color(INK)],
      muted: ['announcement-muted', 'Text/Secondary', color(MUTED)]
    }
  )
  const spacing = addVariables(
    graph,
    'announcement-spacing',
    'Announcement / Spacing',
    modes,
    'FLOAT',
    {
      padding: ['announcement-padding', 'Padding', 24],
      gap: ['announcement-gap', 'Content gap', 12]
    }
  )
  return { ...colors, ...spacing }
}
type Tokens = ReturnType<typeof addTokens>

/** Four squares that the announcements share. */
const motif = ({ accent }: Tokens) =>
  Component({
    name: 'Announcement / motif',
    grid: true,
    columns: '1fr 1fr',
    rows: '1fr 1fr',
    gap: 6,
    w: 56,
    h: 56,
    children: [1, 0.35, 0.35, 1].map((opacity) =>
      Rectangle({ w: 'fill', h: 'fill', rounded: 3, bg: accent, opacity })
    )
  })

const announcement = ({ ink, muted, surface, padding, gap }: Tokens, motifId: string) =>
  Component({
    name: 'Announcement',
    properties: [HEADLINE, DESCRIPTION, DETAILS, SHOW_DETAILS].map((entry) => entry.definition),
    flex: 'row',
    w: 600,
    h: 'hug',
    p: padding,
    gap: padding,
    bg: surface,
    rounded: 16,
    children: [
      Instance({ name: 'Shared motif', of: motifId }),
      column('Content', { gap }, [
        text(HEADLINE.definition.defaultValue, 28, {
          name: 'Headline',
          color: ink,
          w: 'fill',
          weight: 600,
          propertyRefs: [HEADLINE.ref]
        }),
        text(DESCRIPTION.definition.defaultValue, 14, {
          name: 'Description',
          color: ink,
          w: 'fill',
          lineHeight: 22,
          propertyRefs: [DESCRIPTION.ref]
        }),
        text(DETAILS.definition.defaultValue, 12, {
          name: 'Details',
          color: muted,
          w: 'fill',
          lineHeight: 16,
          propertyRefs: [DETAILS.ref, SHOW_DETAILS.ref]
        })
      ])
    ]
  })

/** One announcement at two widths, above the components that it is made of. */
export async function drawAnnouncements(graph: SceneGraph, pageId: string) {
  const tokens = addTokens(graph)
  const root = await draw(
    graph,
    pageId,
    column('Announcement system', { w: 'hug', gap: 32, p: 32, bg: SURFACE }, [
      title('One announcement. Different spaces.')
    ])
  )
  const examples = await draw(graph, root.id, row('Linked examples', { w: 'hug', gap: 32 }))
  const sources = await draw(
    graph,
    root.id,
    column('Editable sources', { w: 'hug', gap: 16 }, [
      label('EDIT THE SOURCES BELOW · WATCH THE EXAMPLES ABOVE')
    ])
  )
  const sourceRow = await draw(graph, sources.id, row('Source components', { w: 'hug', gap: 24 }))
  const drawSource = (name: string, w: number, heading: string, hint: string) =>
    draw(
      graph,
      sourceRow.id,
      column(name, { w, gap: 16 }, [label(heading, { color: SOURCE }), note(hint)])
    )

  const motifSource = await drawSource(
    'Shared motif source',
    192,
    '01 / SHARED MOTIF',
    'Edit these shapes. Every announcement uses this component.'
  )
  const mainSource = await drawSource(
    'Main announcement source',
    600,
    '02 / MAIN ANNOUNCEMENT',
    'Edit the headline or description here to update both linked examples.'
  )
  const motifComponent = await draw(graph, motifSource.id, motif(tokens))
  const { id: of } = await draw(graph, mainSource.id, announcement(tokens, motifComponent.id))

  const drawExample = (name: string, w: number, showsDetails: boolean) => {
    const properties = { [SHOW_DETAILS.definition.id]: String(showsDetails) }
    const example = Instance({ of, w: 'fill', properties })
    return draw(graph, examples.id, column(name, { w, gap: 16 }, [label(name), example]))
  }
  await drawExample('WIDE / ALL DETAILS', 600, true)
  await drawExample('NARROW / DETAILS HIDDEN', 360, false)
  await draw(
    graph,
    root.id,
    note(
      'Try editing the main headline, changing the Accent token, or hiding Details on one instance.',
      { name: 'Editing instructions', w: 900 }
    )
  )
  return root
}
