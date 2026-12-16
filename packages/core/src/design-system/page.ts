import { maxBy } from 'es-toolkit'

import type { Color, SceneGraph, SceneNode } from '@kalka/scene-graph'
import { copyEffects } from '@kalka/scene-graph/copy'

import type { DesignSystemPlan } from './extract'

/** The words the System page is written with, in the person's language. */
export interface SystemPageLabels {
  title: string
  subtitle: string
  colors: string
  typography: string
  fonts: string
  spacing: string
  radius: string
  shadows: string
  components: string
  sample: string
}

export const DEFAULT_SYSTEM_PAGE_LABELS: SystemPageLabels = {
  title: '{name}',
  subtitle: 'Design system made from the layers: every value below is a variable or a style.',
  colors: 'Colors',
  typography: 'Type sizes',
  fonts: 'Fonts',
  spacing: 'Spacing',
  radius: 'Corner radius',
  shadows: 'Shadows',
  components: 'Components',
  sample: 'The quick brown fox jumps over the lazy dog'
}

/** Variables and styles the page shows, by the plan's token names. */
export interface SystemPageTokens {
  variables: ReadonlyMap<string, string>
  effectStyles: ReadonlyMap<string, string>
}

const PAGE_WIDTH = 1440
/** The artboard's width inside its padding. */
const CONTENT_WIDTH = PAGE_WIDTH - 160
const INK: Color = { r: 0.067, g: 0.071, b: 0.086, a: 1 }
const MUTED: Color = { r: 0.42, g: 0.43, b: 0.46, a: 1 }
const LINE: Color = { r: 0.9, g: 0.9, b: 0.91, a: 1 }
const TILE: Color = { r: 0.955, g: 0.955, b: 0.96, a: 1 }
const WHITE: Color = { r: 1, g: 1, b: 1, a: 1 }
const ACCENT: Color = { r: 0.25, g: 0.42, b: 0.95, a: 1 }

const solid = (color: Color) => [{ type: 'SOLID' as const, color, opacity: 1, visible: true }]
const line = (color: Color) => [
  { type: 'SOLID' as const, color, opacity: 1, visible: true, weight: 1, align: 'INSIDE' as const }
]

interface Builder {
  graph: SceneGraph
  tokens: SystemPageTokens
  bodyFont: string | null
}

function frame(b: Builder, parentId: string, name: string, props: Partial<SceneNode> = {}) {
  return b.graph.createNode('FRAME', parentId, {
    name,
    fills: [],
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'HUG',
    ...props
  })
}

function text(
  b: Builder,
  parentId: string,
  characters: string,
  props: { size?: number; weight?: number; color?: Color; family?: string } = {}
) {
  const size = props.size ?? 13
  return b.graph.createNode('TEXT', parentId, {
    name: characters,
    text: characters,
    fontSize: size,
    fontWeight: props.weight ?? 400,
    ...(props.family ? { fontFamily: props.family } : {}),
    lineHeight: Math.round(size * 1.35),
    fills: solid(props.color ?? INK),
    textAutoResize: 'WIDTH_AND_HEIGHT',
    width: Math.max(characters.length * size * 0.55, 8),
    height: Math.round(size * 1.35)
  })
}

function bind(b: Builder, node: SceneNode, field: string, token: string) {
  const variableId = b.tokens.variables.get(token)
  if (variableId) b.graph.bindVariable(node.id, field, variableId)
}

/** The short name of a token, after its group: `Color/Blue/600` reads `Blue/600`. */
function shortName(name: string): string {
  return name.split('/').slice(1).join('/') || name
}

/**
 * A titled section whose list spans the artboard: a wrapping row by default, or a column of
 * rows. Either way the list is as wide as the artboard and as tall as what it holds.
 */
function section(b: Builder, rootId: string, title: string, content: Partial<SceneNode> = {}) {
  const wrapper = frame(b, rootId, title, {
    layoutMode: 'VERTICAL',
    itemSpacing: 24,
    layoutAlignSelf: 'STRETCH'
  })
  text(b, wrapper.id, title, { size: 22, weight: 600 })
  const column = content.layoutMode === 'VERTICAL'
  return frame(b, wrapper.id, `${title} list`, {
    layoutMode: 'HORIZONTAL',
    layoutWrap: 'WRAP',
    itemSpacing: 16,
    counterAxisSpacing: 16,
    layoutAlignSelf: 'STRETCH',
    // The width is the fixed axis: across a row, along a column.
    primaryAxisSizing: column ? 'HUG' : 'FIXED',
    counterAxisSizing: column ? 'FIXED' : 'HUG',
    width: CONTENT_WIDTH,
    ...content
  })
}

function colors(b: Builder, rootId: string, plan: DesignSystemPlan, labels: SystemPageLabels) {
  if (plan.colors.length === 0) return
  const list = section(b, rootId, labels.colors)
  for (const color of plan.colors) {
    const swatch = frame(b, list.id, shortName(color.name), {
      layoutMode: 'VERTICAL',
      itemSpacing: 6,
      width: 148,
      counterAxisSizing: 'FIXED'
    })
    const chip = b.graph.createNode('RECTANGLE', swatch.id, {
      name: color.name,
      width: 148,
      height: 88,
      cornerRadius: 12,
      fills: solid(color.color),
      strokes: line(LINE)
    })
    bind(b, chip, 'fills/0/color', color.name)
    text(b, swatch.id, shortName(color.name), { weight: 500 })
    text(b, swatch.id, color.hex.toUpperCase(), { size: 12, color: MUTED })
  }
}

function typography(b: Builder, rootId: string, plan: DesignSystemPlan, labels: SystemPageLabels) {
  if (plan.fontSizes.length > 0) {
    const list = section(b, rootId, labels.typography, {
      layoutMode: 'VERTICAL',
      layoutWrap: 'NO_WRAP',
      itemSpacing: 20
    })
    for (const size of plan.fontSizes.toReversed()) {
      const row = frame(b, list.id, shortName(size.name), {
        layoutMode: 'HORIZONTAL',
        itemSpacing: 32,
        counterAxisAlign: 'CENTER',
        layoutAlignSelf: 'STRETCH',
        primaryAxisSizing: 'FIXED',
        width: CONTENT_WIDTH
      })
      // The name over its value, in a fixed column so every sample starts at the same place.
      const label = frame(b, row.id, 'Label', {
        layoutMode: 'VERTICAL',
        itemSpacing: 2,
        width: 140,
        counterAxisSizing: 'FIXED'
      })
      text(b, label.id, shortName(size.name), { weight: 500 })
      text(b, label.id, `${size.value} px`, { size: 12, color: MUTED })
      const sample = text(b, row.id, labels.sample, {
        size: size.value,
        family: b.bodyFont ?? undefined
      })
      // The sample wraps in the rest of the row, however large the size.
      b.graph.updateNode(sample.id, { textAutoResize: 'HEIGHT', layoutGrow: 1 })
      bind(b, sample, 'fontSize', size.name)
      const body = plan.fontFamilies.find((font) => font.family === b.bodyFont)
      if (body) bind(b, sample, 'fontFamily', body.name)
    }
  }
  if (plan.fontFamilies.length > 0) {
    const list = section(b, rootId, labels.fonts)
    for (const font of plan.fontFamilies) {
      const tile = frame(b, list.id, font.name, {
        layoutMode: 'VERTICAL',
        itemSpacing: 8,
        paddingTop: 24,
        paddingRight: 24,
        paddingBottom: 24,
        paddingLeft: 24,
        cornerRadius: 16,
        fills: solid(TILE),
        width: 260,
        counterAxisSizing: 'FIXED'
      })
      const sample = text(b, tile.id, 'Aa', { size: 56, weight: 500, family: font.family })
      bind(b, sample, 'fontFamily', font.name)
      text(b, tile.id, font.family, { weight: 500 })
      text(b, tile.id, shortName(font.name), { size: 12, color: MUTED })
    }
  }
}

/** The site's brand color: the most saturated color of its palette. */
function accentColor(plan: DesignSystemPlan): Color | null {
  const chroma = (color: Color) =>
    Math.max(color.r, color.g, color.b) - Math.min(color.r, color.g, color.b)
  const best = maxBy(plan.colors, (color) => chroma(color.color))
  return best && chroma(best.color) > 0.2 ? best.color : null
}

function spacing(b: Builder, rootId: string, plan: DesignSystemPlan, labels: SystemPageLabels) {
  if (plan.spacing.length === 0) return
  const list = section(b, rootId, labels.spacing, {
    layoutMode: 'VERTICAL',
    layoutWrap: 'NO_WRAP',
    itemSpacing: 12
  })
  const accent = accentColor(plan)
  for (const space of plan.spacing) {
    const row = frame(b, list.id, space.name, {
      layoutMode: 'HORIZONTAL',
      itemSpacing: 24,
      counterAxisAlign: 'CENTER'
    })
    const label = text(b, row.id, `${space.value} px`, { color: MUTED })
    b.graph.updateNode(label.id, { textAutoResize: 'HEIGHT', width: 80 })
    const bar = b.graph.createNode('RECTANGLE', row.id, {
      name: space.name,
      width: Math.max(space.value, 1),
      height: 16,
      cornerRadius: 3,
      fills: solid(accent ?? ACCENT)
    })
    bind(b, bar, 'width', space.name)
  }
}

function radius(b: Builder, rootId: string, plan: DesignSystemPlan, labels: SystemPageLabels) {
  if (plan.radii.length === 0) return
  const list = section(b, rootId, labels.radius)
  for (const corner of plan.radii) {
    const tile = frame(b, list.id, corner.name, { layoutMode: 'VERTICAL', itemSpacing: 8 })
    const shape = b.graph.createNode('RECTANGLE', tile.id, {
      name: corner.name,
      width: 96,
      height: 96,
      cornerRadius: corner.value,
      fills: solid(TILE),
      strokes: line(LINE)
    })
    bind(b, shape, 'cornerRadius', corner.name)
    const value = corner.value >= 9999 ? '∞' : `${corner.value} px`
    text(b, tile.id, shortName(corner.name), { weight: 500 })
    text(b, tile.id, value, { size: 12, color: MUTED })
  }
}

function shadows(b: Builder, rootId: string, plan: DesignSystemPlan, labels: SystemPageLabels) {
  if (plan.shadows.length === 0) return
  const list = section(b, rootId, labels.shadows, { itemSpacing: 32, counterAxisSpacing: 32 })
  for (const shadow of plan.shadows) {
    const card = frame(b, list.id, shadow.name, {
      layoutMode: 'VERTICAL',
      paddingTop: 20,
      paddingRight: 20,
      paddingBottom: 20,
      paddingLeft: 20,
      width: 200,
      height: 120,
      primaryAxisSizing: 'FIXED',
      counterAxisSizing: 'FIXED',
      cornerRadius: 16,
      fills: solid(WHITE),
      effects: copyEffects(shadow.effects),
      effectStyleId: b.tokens.effectStyles.get(shadow.name) ?? null
    })
    text(b, card.id, shortName(shadow.name), { weight: 500 })
  }
}

/**
 * Draws a design system on its own page, as one artboard: colors, type sizes, fonts, spacing,
 * radii and shadows, each sample bound to its variable or style so the page follows the system.
 * Returns the artboard and the list the components go in, when the plan has components.
 */
export function buildSystemPage(
  graph: SceneGraph,
  pageId: string,
  plan: DesignSystemPlan,
  tokens: SystemPageTokens,
  labels: SystemPageLabels = DEFAULT_SYSTEM_PAGE_LABELS
): { rootId: string; componentListId: string | null } {
  const b: Builder = { graph, tokens, bodyFont: plan.fontFamilies.at(0)?.family ?? null }
  const root = frame(b, pageId, plan.name, {
    x: 0,
    y: 0,
    width: PAGE_WIDTH,
    layoutMode: 'VERTICAL',
    itemSpacing: 64,
    paddingTop: 80,
    paddingRight: 80,
    paddingBottom: 96,
    paddingLeft: 80,
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'FIXED',
    fills: solid(WHITE),
    clipsContent: true
  })
  const header = frame(b, root.id, 'Header', { layoutMode: 'VERTICAL', itemSpacing: 12 })
  text(b, header.id, labels.title.replace('{name}', plan.name), { size: 44, weight: 700 })
  text(b, header.id, labels.subtitle, { size: 16, color: MUTED })
  colors(b, root.id, plan, labels)
  typography(b, root.id, plan, labels)
  spacing(b, root.id, plan, labels)
  radius(b, root.id, plan, labels)
  shadows(b, root.id, plan, labels)
  const componentListId =
    plan.components.length > 0
      ? section(b, root.id, labels.components, {
          itemSpacing: 32,
          counterAxisSpacing: 32,
          counterAxisAlign: 'CENTER'
        }).id
      : null
  return { rootId: root.id, componentListId }
}
