import type {
  SceneGraph,
  SceneNode,
  VariableScope,
  VariableType,
  VariableValue
} from '@kalka/scene-graph'
import { copyEffects } from '@kalka/scene-graph/copy'

import { componentFromNode } from '#core/figma-api/components'

import { replaceWithInstance } from './components'
import type { DesignSystemPlan, TokenUse } from './extract'
import { buildSystemPage, DEFAULT_SYSTEM_PAGE_LABELS, type SystemPageLabels } from './page'

export interface DesignSystemOptions {
  /** The new page's name; a number is added when a page has it already. */
  pageName?: string
  labels?: SystemPageLabels
}

/** What a design system was made of, for the person to read. */
export interface DesignSystemCounts {
  colors: number
  fontSizes: number
  fonts: number
  spacing: number
  radii: number
  shadows: number
  components: number
  /** Layer values bound to the system's variables and styles. */
  bound: number
  /** Copies of the site's elements replaced by component instances. */
  instances: number
}

export interface DesignSystemResult {
  pageId: string
  rootId: string
  collectionId: string
  componentIds: string[]
  counts: DesignSystemCounts
}

function uniquePageName(graph: SceneGraph, name: string): string {
  const taken = new Set(graph.getPages(true).map((page) => page.name))
  let candidate = name
  for (let index = 2; taken.has(candidate); index++) candidate = `${name} ${index}`
  return candidate
}

const PAINT_PATH = /^(fills|strokes)\/(\d+)\/color$/

/** Gives a layer the token's value, then binds the field to the token's variable. */
function bindUse(graph: SceneGraph, use: TokenUse, variableId: string, value: VariableValue) {
  const node = graph.getNode(use.nodeId)
  if (!node) return false
  const paint = PAINT_PATH.exec(use.field)
  if (paint && typeof value === 'object' && 'r' in value) {
    const key = paint[1] === 'fills' ? 'fills' : 'strokes'
    const index = Number(paint[2])
    const paints = node[key].map((entry, at) =>
      at === index ? { ...entry, color: { ...value, a: entry.color.a } } : entry
    )
    graph.updateNode(node.id, { [key]: paints })
  } else if (!paint && Reflect.get(node, use.field) !== value) {
    graph.updateNode(node.id, { [use.field]: value })
  }
  graph.bindVariable(node.id, use.field, variableId)
  return true
}

/**
 * Makes a design system plan real in the document: a variable collection named after the system
 * with its colors, fonts, type sizes, spacing and radii, effect styles for its shadows, every
 * layer the plan read bound to them, a new page that shows the system, and the site's buttons,
 * fields and cards made components there, their copies on the site replaced by instances.
 */
export function applyDesignSystem(
  graph: SceneGraph,
  plan: DesignSystemPlan,
  options: DesignSystemOptions = {}
): DesignSystemResult {
  const collection = graph.createCollection(plan.name)
  const variables = new Map<string, string>()
  let bound = 0

  const addVariable = (
    name: string,
    type: VariableType,
    value: VariableValue,
    scopes: VariableScope[],
    uses: readonly TokenUse[]
  ) => {
    const variable = graph.createVariable(name, type, collection.id, value)
    variable.scopes = scopes
    if (type === 'FLOAT') variable.unit = 'px'
    variables.set(name, variable.id)
    for (const use of uses) if (bindUse(graph, use, variable.id, value)) bound++
  }

  for (const color of plan.colors)
    addVariable(
      color.name,
      'COLOR',
      color.color,
      ['ALL_FILLS', 'STROKE', 'EFFECT_COLOR'],
      color.uses
    )
  for (const font of plan.fontFamilies)
    addVariable(font.name, 'STRING', font.family, ['FONT_FAMILY'], font.uses)
  for (const size of plan.fontSizes)
    addVariable(size.name, 'FLOAT', size.value, ['FONT_SIZE'], size.uses)
  for (const space of plan.spacing)
    addVariable(space.name, 'FLOAT', space.value, ['GAP'], space.uses)
  for (const corner of plan.radii)
    addVariable(corner.name, 'FLOAT', corner.value, ['CORNER_RADIUS'], corner.uses)

  const page = graph.addPage(uniquePageName(graph, options.pageName ?? 'System'))
  const styleHost = graph.getPages(true).find((candidate) => candidate.internalOnly) ?? page
  const effectStyles = new Map<string, string>()
  for (const shadow of plan.shadows) {
    const style = graph.createNode('RECTANGLE', styleHost.id, {
      name: shadow.name,
      effects: copyEffects(shadow.effects),
      sharedStyleType: 'EFFECT',
      internalOnly: true
    })
    const styleId = crypto.randomUUID()
    graph.setNodeFieldsRaw(style.id, { source: { ...style.source, id: styleId } })
    effectStyles.set(shadow.name, styleId)
    for (const nodeId of shadow.nodeIds) {
      if (!graph.getNode(nodeId)) continue
      graph.updateNode(nodeId, { effectStyleId: styleId, effects: copyEffects(shadow.effects) })
      bound++
    }
  }

  const { rootId, componentListId } = buildSystemPage(
    graph,
    page.id,
    plan,
    { variables, effectStyles },
    options.labels ?? DEFAULT_SYSTEM_PAGE_LABELS
  )

  const componentIds: string[] = []
  let instances = 0
  if (componentListId) {
    // Buttons and fields first, so the cards made after them hold their instances.
    for (const planned of plan.components) {
      const source = graph.getNode(planned.sourceId)
      if (!source) continue
      const copy = graph.cloneTree(source.id, componentListId, {
        x: 0,
        y: 0,
        layoutPositioning: 'AUTO',
        layoutGrow: 0,
        layoutAlignSelf: 'AUTO'
      })
      if (!copy) continue
      const component: SceneNode = componentFromNode(graph, copy, componentListId)
      graph.updateNode(component.id, { name: planned.name })
      componentIds.push(component.id)
      for (const occurrenceId of planned.occurrenceIds) {
        if (replaceWithInstance(graph, occurrenceId, component.id)) instances++
      }
    }
  }

  return {
    pageId: page.id,
    rootId,
    collectionId: collection.id,
    componentIds,
    counts: {
      colors: plan.colors.length,
      fontSizes: plan.fontSizes.length,
      fonts: plan.fontFamilies.length,
      spacing: plan.spacing.length,
      radii: plan.radii.length,
      shadows: plan.shadows.length,
      components: componentIds.length,
      bound,
      instances
    }
  }
}
