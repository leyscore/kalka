import { groupBy, orderBy } from 'es-toolkit/array'

import type { Color, Effect, SceneGraph, SceneNode } from '@kalka/scene-graph'
import { colorDistance, colorToHex } from '@kalka/scene-graph/color'

import type { TweakBinding } from '#core/editor/tweaks/plan'

import { componentKind, componentSignature, type ComponentKind } from './components'
import { colorNameText, nameColors, radiusNames, sizeNamesAround, uniqueNames } from './names'

/**
 * A layer field that a token's value came from, and is bound to it; `field` is a binding path:
 * `fills/0/color`, `itemSpacing`, `fontSize`. The same shape as a tweak's binding.
 */
export type TokenUse = TweakBinding

export interface PlannedColor {
  name: string
  color: Color
  hex: string
  uses: TokenUse[]
}

export interface PlannedNumber {
  name: string
  value: number
  uses: TokenUse[]
}

export interface PlannedFont {
  name: string
  family: string
  uses: TokenUse[]
}

export interface PlannedShadow {
  name: string
  effects: Effect[]
  nodeIds: string[]
}

export interface PlannedComponent {
  name: string
  kind: ComponentKind
  /** The layer the component is made from; one of the occurrences. */
  sourceId: string
  /** Every copy of the element on the site, which become instances. */
  occurrenceIds: string[]
}

/** A site's design system as found in its layers, ready to be made into variables and components. */
export interface DesignSystemPlan {
  name: string
  colors: PlannedColor[]
  fontFamilies: PlannedFont[]
  fontSizes: PlannedNumber[]
  spacing: PlannedNumber[]
  radii: PlannedNumber[]
  shadows: PlannedShadow[]
  components: PlannedComponent[]
}

/** Colors closer than this (RGB distance, 0–441) are one color written slightly differently. */
const COLOR_MERGE_DISTANCE = 6
const MAX_COLORS = 32
const MAX_SPACING = 16
const MAX_RADII = 8
const MAX_SHADOWS = 6
const MAX_COMPONENTS: Record<ComponentKind, number> = { button: 4, input: 3, card: 3 }
/** Cards are made components only when the site repeats them. */
const MIN_OCCURRENCES: Record<ComponentKind, number> = { button: 1, input: 1, card: 2 }
/** Radius written for a pill: larger than any layer it rounds. */
export const FULL_RADIUS = 9999
const SPACING_FIELDS = [
  'itemSpacing',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft'
] as const
const RADIUS_TYPES = new Set(['FRAME', 'RECTANGLE', 'COMPONENT'])

interface Found {
  colors: Array<{ color: Color; use: TokenUse }>
  families: Array<{ family: string; size: number; use: TokenUse }>
  /** `weight` is how much text the size sets, so body copy outweighs a few short labels. */
  sizes: Array<{ value: number; weight: number; use: TokenUse }>
  spacing: Array<{ value: number; use: TokenUse }>
  radii: Array<{ value: number; pill: boolean; use: TokenUse }>
  shadows: Array<{ key: string; effects: Effect[]; nodeId: string }>
  components: Array<{ kind: ComponentKind; signature: string; nodeId: string }>
}

const roundHalf = (value: number) => Math.round(value * 2) / 2

function collectPaints(node: SceneNode, found: Found) {
  const visit = (paints: SceneNode['fills'], field: 'fills' | 'strokes') => {
    paints.forEach((paint, index) => {
      const path = `${field}/${index}/color`
      if (paint.type !== 'SOLID' || !paint.visible || paint.opacity < 1 || paint.color.a < 1) return
      if (node.boundVariables[path]) return
      found.colors.push({ color: paint.color, use: { nodeId: node.id, field: path } })
    })
  }
  visit(node.fills, 'fills')
  visit(node.strokes, 'strokes')
}

function collectNumbers(node: SceneNode, found: Found) {
  const free = (field: string) => !node.boundVariables[field]
  if (node.type === 'TEXT') {
    if (free('fontSize') && node.fontSize > 0)
      found.sizes.push({
        value: roundHalf(node.fontSize),
        weight: Math.max(node.text.length, 1),
        use: { nodeId: node.id, field: 'fontSize' }
      })
    if (free('fontFamily') && node.fontFamily)
      found.families.push({
        family: node.fontFamily,
        size: node.fontSize,
        use: { nodeId: node.id, field: 'fontFamily' }
      })
    return
  }
  for (const field of SPACING_FIELDS) {
    const value = node[field]
    if (field === 'itemSpacing' && node.layoutMode === 'NONE') continue
    if (value > 0 && free(field))
      found.spacing.push({ value: roundHalf(value), use: { nodeId: node.id, field } })
  }
  if (
    RADIUS_TYPES.has(node.type) &&
    !node.independentCorners &&
    node.cornerRadius > 0 &&
    free('cornerRadius')
  ) {
    const pill = node.cornerRadius >= Math.min(node.width, node.height) / 2
    found.radii.push({
      value: roundHalf(node.cornerRadius),
      pill,
      use: { nodeId: node.id, field: 'cornerRadius' }
    })
  }
  const shadows = node.effects.filter((effect) => effect.visible && effect.type === 'DROP_SHADOW')
  if (shadows.length > 0 && !node.effectStyleId) {
    const key = JSON.stringify(
      shadows.map((effect) => [
        effect.offset,
        effect.radius,
        effect.spread,
        colorToHex(effect.color),
        effect.color.a.toFixed(2)
      ])
    )
    found.shadows.push({ key, effects: shadows, nodeId: node.id })
  }
}

function collect(graph: SceneGraph, rootIds: readonly string[]): Found {
  const found: Found = {
    colors: [],
    families: [],
    sizes: [],
    spacing: [],
    radii: [],
    shadows: [],
    components: []
  }
  const visit = (node: SceneNode, isRoot: boolean, inCard: boolean) => {
    // Instances follow their component, whose own layers are the ones to bind.
    if (!node.visible || node.type === 'INSTANCE') return
    collectPaints(node, found)
    collectNumbers(node, found)
    const kind = isRoot ? null : componentKind(graph, node)
    if (kind && !(kind === 'card' && inCard))
      found.components.push({ kind, signature: componentSignature(graph, node), nodeId: node.id })
    // A button stands for its label; its insides are not elements of their own.
    if (kind === 'button' || kind === 'input') {
      for (const child of graph.getChildren(node.id)) visitInside(child)
      return
    }
    for (const child of graph.getChildren(node.id)) visit(child, false, inCard || kind === 'card')
  }
  const visitInside = (node: SceneNode) => {
    if (!node.visible || node.type === 'INSTANCE') return
    collectPaints(node, found)
    collectNumbers(node, found)
    for (const child of graph.getChildren(node.id)) visitInside(child)
  }
  for (const id of rootIds) {
    const root = graph.getNode(id)
    if (root) visit(root, true, false)
  }
  return found
}

function planColors(found: Found): PlannedColor[] {
  const byHex = groupBy(found.colors, (entry) => colorToHex(entry.color))
  const clusters: Array<{ color: Color; uses: TokenUse[] }> = []
  for (const entries of orderBy(Object.values(byHex), [(group) => group.length], ['desc'])) {
    const color = entries[0].color
    const near = clusters.find(
      (cluster) => colorDistance(cluster.color, color) <= COLOR_MERGE_DISTANCE
    )
    const uses = entries.map((entry) => entry.use)
    if (near) near.uses.push(...uses)
    else clusters.push({ color, uses })
  }
  // A color used once among many is usually an accident of the page, not part of its palette.
  const kept = (
    clusters.length > 16 ? clusters.filter((cluster) => cluster.uses.length > 1) : clusters
  ).slice(0, MAX_COLORS)
  const colorNames = nameColors(kept.map((cluster) => cluster.color))
  const names = uniqueNames(colorNames.map((name) => `Color/${colorNameText(name)}`))
  const planned = kept.map((cluster, index) => ({
    name: names[index],
    family: colorNames[index].family,
    step: colorNames[index].step ?? 0,
    color: { ...cluster.color, a: 1 },
    hex: colorToHex(cluster.color),
    uses: cluster.uses
  }))
  // Families in order of name, each from its lightest step to its darkest.
  return orderBy(planned, ['family', 'step'], ['asc', 'asc']).map(
    ({ family: _family, step: _step, ...color }) => color
  )
}

function groupValues(entries: ReadonlyArray<{ value: number; use: TokenUse }>) {
  const groups = groupBy(entries, (entry) => String(entry.value))
  return Object.values(groups).map((group) => ({
    value: group[0].value,
    uses: group.map((entry) => entry.use)
  }))
}

function planFontSizes(found: Found): PlannedNumber[] {
  const groups = orderBy(groupValues(found.sizes), ['value'], ['asc'])
  if (groups.length === 0) return []
  const weights = new Map<number, number>()
  for (const size of found.sizes)
    weights.set(size.value, (weights.get(size.value) ?? 0) + size.weight)
  const body = orderBy(
    groups,
    [(group) => weights.get(group.value) ?? 0, 'value'],
    ['desc', 'asc']
  )[0]
  const names = sizeNamesAround(groups.length, groups.indexOf(body))
  return groups.map((group, index) => ({ name: `Font size/${names[index]}`, ...group }))
}

function planFontFamilies(found: Found): PlannedFont[] {
  const groups = Object.values(groupBy(found.families, (entry) => entry.family))
  if (groups.length === 0) return []
  const byUse = orderBy(groups, [(group) => group.length], ['desc'])
  const body = byUse[0][0].family
  const largest = orderBy(found.families, ['size'], ['desc'])[0].family
  const named = byUse.map((group) => {
    const family = group[0].family
    let role = family
    if (family === body) role = 'Body'
    else if (family === largest) role = 'Heading'
    return { role, family, uses: group.map((entry) => entry.use) }
  })
  const names = uniqueNames(named.map((entry) => `Font/${entry.role}`))
  return named.map((entry, index) => ({
    name: names[index],
    family: entry.family,
    uses: entry.uses
  }))
}

function formatValue(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1)
}

function planSpacing(found: Found): PlannedNumber[] {
  let groups = orderBy(groupValues(found.spacing), [(group) => group.uses.length], ['desc'])
  // A value used once is still the site's, unless the site uses more values than a scale holds.
  if (groups.length > MAX_SPACING) groups = groups.filter((group) => group.uses.length > 1)
  return orderBy(groups.slice(0, MAX_SPACING), ['value'], ['asc']).map((group) => ({
    name: `Spacing/${formatValue(group.value)}`,
    ...group
  }))
}

function planRadii(found: Found): PlannedNumber[] {
  const pills = found.radii.filter((entry) => entry.pill)
  const groups = orderBy(
    groupValues(found.radii.filter((entry) => !entry.pill)),
    [(group) => group.uses.length],
    ['desc']
  ).slice(0, MAX_RADII)
  const sorted = orderBy(groups, ['value'], ['asc'])
  const names = radiusNames(sorted.length)
  const planned = sorted.map((group, index) => ({ name: `Radius/${names[index]}`, ...group }))
  if (pills.length > 0)
    planned.push({ name: 'Radius/full', value: FULL_RADIUS, uses: pills.map((entry) => entry.use) })
  return planned
}

function planShadows(found: Found): PlannedShadow[] {
  const groups = orderBy(
    Object.values(groupBy(found.shadows, (entry) => entry.key)),
    [(group) => group.length],
    ['desc']
  ).slice(0, MAX_SHADOWS)
  const blur = (group: (typeof groups)[number]) =>
    Math.max(...group[0].effects.map((effect) => effect.radius))
  const sorted = orderBy(groups, [blur], ['asc'])
  const names = radiusNames(sorted.length)
  return sorted.map((group, index) => ({
    name: `Shadow/${names[index]}`,
    effects: group[0].effects,
    nodeIds: group.map((entry) => entry.nodeId)
  }))
}

const KIND_NAMES: Record<ComponentKind, { single: string; ranked: readonly string[] }> = {
  button: { single: 'Button', ranked: ['Button/Primary', 'Button/Secondary', 'Button/Tertiary'] },
  input: { single: 'Input', ranked: ['Input', 'Input/Secondary'] },
  card: { single: 'Card', ranked: ['Card', 'Card/Secondary'] }
}

function planComponents(found: Found): PlannedComponent[] {
  const planned: PlannedComponent[] = []
  for (const kind of ['button', 'input', 'card'] as const) {
    const groups = orderBy(
      Object.values(
        groupBy(
          found.components.filter((entry) => entry.kind === kind),
          (entry) => entry.signature
        )
      ).filter((group) => group.length >= MIN_OCCURRENCES[kind]),
      [(group) => group.length],
      ['desc']
    ).slice(0, MAX_COMPONENTS[kind])
    const { single, ranked } = KIND_NAMES[kind]
    const names = uniqueNames(
      groups.map((_, index) =>
        groups.length === 1 ? single : (ranked[index] ?? `${single}/${index + 1}`)
      )
    )
    groups.forEach((group, index) => {
      const occurrenceIds = group.map((entry) => entry.nodeId)
      planned.push({ name: names[index], kind, sourceId: occurrenceIds[0], occurrenceIds })
    })
  }
  return planned
}

/**
 * Reads a design system out of layers, such as a site imported from its link: the colors,
 * type, spacing, radii and shadows its layers really use, grouped and named, and the buttons,
 * fields and cards it repeats. Nothing is changed; {@link applyDesignSystem} makes the plan real.
 */
export function planDesignSystem(
  graph: SceneGraph,
  rootIds: readonly string[],
  name?: string
): DesignSystemPlan {
  const found = collect(graph, rootIds)
  const first = rootIds.map((id) => graph.getNode(id)).find((node) => node !== undefined)
  return {
    name: name?.trim() || first?.name || 'Design system',
    colors: planColors(found),
    fontFamilies: planFontFamilies(found),
    fontSizes: planFontSizes(found),
    spacing: planSpacing(found),
    radii: planRadii(found),
    shadows: planShadows(found),
    components: planComponents(found)
  }
}

/** Whether a plan found anything worth making into a system. */
export function isEmptyPlan(plan: DesignSystemPlan): boolean {
  return (
    plan.colors.length === 0 &&
    plan.fontSizes.length === 0 &&
    plan.spacing.length === 0 &&
    plan.radii.length === 0 &&
    plan.components.length === 0
  )
}
