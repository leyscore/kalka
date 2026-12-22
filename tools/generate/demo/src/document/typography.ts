import { chunk } from 'es-toolkit/array'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import { parseColor } from '@kalka/scene-graph/color'

import { board, column, draw, label, note, row, subtitle, text, TINT, title } from './kit.ts'

const ARTICLE = column('Editable article', { w: 600, gap: 16, p: 24, rounded: 16, bg: TINT }, [
  label('A NOTE ON MAKING THINGS'),
  text('Leave room for\na better idea.', 36, {
    name: 'Article headline',
    w: 'fill',
    lineHeight: 42,
    weight: 600
  }),
  text('Good typography gives every thought a place.', 18, {
    name: 'Article introduction',
    w: 'fill',
    lineHeight: 26
  }),
  text(
    'Start with a clear headline. Give the supporting text enough space to breathe. Keep the details quiet, but never so quiet that they disappear.',
    14,
    { name: 'Article body', w: 'fill', lineHeight: 22 }
  ),
  label('FIELD NOTES / 01 · EDITABLE TEXT, NOT OUTLINES')
])

/** The sizes of the article, and what each is for. */
const HIERARCHY = {
  'Headline · 36 / 42': 'The first thing to read. Keep its rhythm when the words change.',
  'Introduction · 18 / 26': 'A second voice, not a second headline.',
  'Body · 14 / 22': 'Readable lines, generous leading, and a content-sized frame.',
  'Details · 12': 'Supporting information with enough contrast to stay useful.'
}

/** Texts that look different with a feature of their font, and how each writes the feature. */
const FEATURES = {
  'Discretionary ligatures': { sample: 'What!? Really?!', settings: ['DLIG ON', 'DLIG OFF'] },
  Kerning: { sample: 'AVATAR WAVE', settings: ['KERN ON', 'KERN OFF'] },
  'Tabular and proportional figures': {
    sample: '1,111.00 / 8,888.00',
    settings: ['TNUM ON · PNUM OFF', 'TNUM OFF · PNUM ON']
  }
}

const readFeatures = (setting: string): SceneNode['fontFeatures'] =>
  chunk(setting.replace(' · ', ' ').split(' '), 2).map(([tag, state]) => ({
    tag,
    enabled: state === 'ON'
  }))

const UNDERLINES = [
  { name: 'Wavy underline', style: 'WAVY', color: '#E5484D', thickness: 1.6 },
  { name: 'Dotted underline', style: 'DOTTED', color: '#4F46E5', thickness: 2 }
] as const

/** Draws a line of text with fields that Design JSX has no name for. */
async function drawSample(
  graph: SceneGraph,
  parentId: string,
  name: string,
  content: string,
  fields: Partial<SceneNode>
): Promise<void> {
  const sample = await draw(graph, parentId, text(content, 24, { name, lineHeight: 36, w: 'fill' }))
  graph.updateNode(sample.id, { fontFeatures: [], ...fields })
}

async function drawFeatures(graph: SceneGraph, parentId: string): Promise<void> {
  const section = await draw(
    graph,
    parentId,
    column('OpenType comparisons', { gap: 16 }, [
      label('02 / OPENTYPE · THE SAME TEXT, DIFFERENT FEATURES')
    ])
  )
  const pairs = await draw(graph, section.id, row('Feature pairs', { gap: 24 }))
  for (const [name, { sample, settings }] of Object.entries(FEATURES)) {
    const pair = await draw(graph, pairs.id, column(name, { gap: 8 }, [subtitle(name)]))
    for (const setting of settings) {
      await draw(graph, pair.id, label(setting))
      const fontFeatures = readFeatures(setting)
      await drawSample(graph, pair.id, `${name} / ${setting}`, sample, { fontFeatures })
    }
  }
  await draw(
    graph,
    section.id,
    note(
      'Feature support depends on the font. Raw tags are preserved even when a typeface has no matching alternate.'
    )
  )
}

async function drawUnderlines(graph: SceneGraph, parentId: string): Promise<void> {
  const section = await draw(
    graph,
    parentId,
    column('Text decorations', { gap: 16 }, [
      label('03 / DECORATION · NATIVE TEXT, NOT DRAWN LINES')
    ])
  )
  const samples = await draw(graph, section.id, row('Decoration samples', { gap: 24 }))
  for (const { name, style, color, thickness } of UNDERLINES) {
    const { id } = await draw(graph, samples.id, column(name, { gap: 8 }))
    await drawSample(graph, id, name, 'Keep this thought.', {
      textDecoration: 'UNDERLINE',
      textDecorationStyle: style,
      textDecorationFills: [{ type: 'SOLID', color: parseColor(color), opacity: 1, visible: true }],
      textDecorationThickness: thickness
    })
    await draw(graph, id, label(`${name} · ${thickness}px`))
  }
}

/** Text at work: sizes in an article, the features of fonts, and underlines. */
export async function drawTypography(graph: SceneGraph, pageId: string): Promise<void> {
  const roles = Object.entries(HIERARCHY).map(([role, use]) =>
    column('Frame', { gap: 6 }, [subtitle(role), note(use)])
  )
  const guide = column('Type hierarchy guide', { gap: 24 }, [label('01 / HIERARCHY'), ...roles])
  const root = await draw(
    graph,
    pageId,
    board('Typography workbench', [
      title('Type that holds together.'),
      row('Hierarchy in context', { gap: 32 }, [ARTICLE, guide])
    ])
  )
  await drawFeatures(graph, root.id)
  await drawUnderlines(graph, root.id)
}
