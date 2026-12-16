import {
  tweakColorLCH,
  type TweakValue,
  type Color,
  type SceneGraph,
  type SceneNode,
  type TweakKind,
  type VariableScope
} from '@kalka/scene-graph'
import { colorToHex8 } from '@kalka/scene-graph/color'

/** Text at this size and above is a heading; smaller text is body text. */
export const HEADING_FONT_SIZE = 24
/** Corners this round or rounder are pills, which stay pills whatever the radius slider says. */
const PILL_RADIUS = 500
/** Below this OKLCH chroma a color is a grey, which contrast adjusts. */
const GREY_CHROMA = 0.04
/** From this OKLCH chroma a color is vivid enough to be an accent. */
const ACCENT_CHROMA = 0.08
/** Tints of the accent, such as a pale badge behind accent text, move with it from this chroma. */
const ACCENT_TINT_CHROMA = 0.02
/** How far in hue a color may sit from the main accent and still move with it. */
const ACCENT_HUE_SPREAD = 25

const SPACING_FIELDS = [
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'itemSpacing',
  'counterAxisSpacing',
  'gridRowGap',
  'gridColumnGap'
] as const satisfies readonly (keyof SceneNode)[]

const CORNER_FIELDS = [
  'topLeftRadius',
  'topRightRadius',
  'bottomRightRadius',
  'bottomLeftRadius'
] as const satisfies readonly (keyof SceneNode)[]

/** One binding a tweak makes: a layer's field and the value it holds now. */
export interface TweakBinding {
  nodeId: string
  field: string
}

/** One variable a tweak needs: every binding that holds the same value. */
export interface PlannedTweakValue {
  /** The value as it is drawn now. */
  value: TweakValue
  /** For fonts: whether the family is the headings' or the body's. */
  role?: 'headings' | 'text'
  /** A short readable key for the variable's name, such as `24` or `#1f2937`. */
  key: string
  bindings: TweakBinding[]
}

export interface PlannedTweak {
  kind: TweakKind
  values: PlannedTweakValue[]
}

/** The variable scope each kind's variables are offered in. */
export const TWEAK_SCOPES: Readonly<Record<TweakKind, VariableScope[]>> = {
  spacing: ['GAP'],
  radius: ['CORNER_RADIUS'],
  headings: ['FONT_SIZE'],
  text: ['FONT_SIZE'],
  contrast: ['TEXT_FILL'],
  shadow: ['EFFECT_FLOAT'],
  accent: ['ALL_FILLS', 'STROKE', 'EFFECT_COLOR'],
  color: ['ALL_FILLS', 'STROKE', 'EFFECT_COLOR'],
  dark: ['ALL_FILLS', 'STROKE'],
  font: ['FONT_FAMILY']
}

const oklch = tweakColorLCH

function hueDistance(a: number, b: number): number {
  const turn = Math.abs(a - b) % 360
  return turn > 180 ? 360 - turn : turn
}

function numberKey(value: number): string {
  return String(Math.round(value * 100) / 100)
}

class Collector {
  readonly #groups = new Map<TweakKind, Map<string, PlannedTweakValue>>()

  add(
    kind: TweakKind,
    key: string,
    value: TweakValue,
    binding: TweakBinding,
    role?: PlannedTweakValue['role']
  ) {
    let groups = this.#groups.get(kind)
    if (!groups) {
      groups = new Map()
      this.#groups.set(kind, groups)
    }
    const group = groups.get(key)
    if (group) group.bindings.push(binding)
    else groups.set(key, { value, key, bindings: [binding], ...(role ? { role } : {}) })
  }

  addNumber(kind: TweakKind, node: SceneNode, field: string, value: number) {
    if (!Number.isFinite(value) || value <= 0) return
    this.add(kind, numberKey(value), value, { nodeId: node.id, field })
  }

  /** Lengths from small to large; colors from the most vivid, so the accent's own comes first. */
  plan(): PlannedTweak[] {
    const order = (value: TweakValue) => {
      if (typeof value === 'number') return value
      if (typeof value === 'string') return 0
      return -oklch(value).c
    }
    return [...this.#groups].map(([kind, groups]) => ({
      kind,
      values: [...groups.values()].sort((a, b) => order(a.value) - order(b.value))
    }))
  }
}

/** A solid, visible paint's color as a color binding resolves it: the paint opacity as alpha. */
function paintColor(paint: SceneNode['fills'][number]): Color | undefined {
  if (paint.type !== 'SOLID' || !paint.visible) return undefined
  return { ...paint.color, a: paint.color.a * paint.opacity }
}

/** The layers a tweak reaches: the artboard and everything inside it but instance contents. */
function tweakableNodes(graph: SceneGraph, artboardId: string): SceneNode[] {
  const nodes: SceneNode[] = []
  const pending = [artboardId]
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    const node = graph.getNode(id)
    if (!node) continue
    nodes.push(node)
    // An instance's layers follow its component; binding them would detach them as overrides.
    if (node.type !== 'INSTANCE') pending.push(...node.childIds)
  }
  return nodes
}

function collectLengths(collector: Collector, node: SceneNode) {
  const free = (field: string) => !(field in node.boundVariables)
  if (node.layoutMode !== 'NONE') {
    for (const field of SPACING_FIELDS) {
      if (free(field)) collector.addNumber('spacing', node, field, node[field])
    }
  }
  if (node.independentCorners) {
    for (const field of CORNER_FIELDS) {
      if (free(field) && node[field] < PILL_RADIUS)
        collector.addNumber('radius', node, field, node[field])
    }
  } else if (free('cornerRadius') && node.cornerRadius < PILL_RADIUS) {
    collector.addNumber('radius', node, 'cornerRadius', node.cornerRadius)
  }
  if (node.type === 'TEXT') {
    const role = node.fontSize >= HEADING_FONT_SIZE ? 'headings' : 'text'
    if (free('fontSize')) collector.addNumber(role, node, 'fontSize', node.fontSize)
    if (free('fontFamily') && node.fontFamily) {
      const binding = { nodeId: node.id, field: 'fontFamily' }
      collector.add('font', `${role}/${node.fontFamily}`, node.fontFamily, binding, role)
    }
  }
  node.effects.forEach((effect, index) => {
    if (effect.type !== 'DROP_SHADOW' || !effect.visible) return
    const radius = `effects/${index}/radius`
    const offsetY = `effects/${index}/offsetY`
    if (free(radius)) collector.addNumber('shadow', node, radius, effect.radius)
    if (free(offsetY)) collector.addNumber('shadow', node, offsetY, effect.offset.y)
  })
}

interface PaintUse {
  node: SceneNode
  field: string
  color: Color
}

/** Solid paints, and the colors of shadows, which an accent tints as well. */
function paintUses(node: SceneNode): PaintUse[] {
  const uses: PaintUse[] = []
  for (const list of ['fills', 'strokes'] as const) {
    node[list].forEach((paint, index) => {
      const field = `${list}/${index}/color`
      const color = paintColor(paint)
      if (color && !(field in node.boundVariables)) uses.push({ node, field, color })
    })
  }
  node.effects.forEach((effect, index) => {
    const field = `effects/${index}/color`
    if (effect.type !== 'DROP_SHADOW' && effect.type !== 'INNER_SHADOW') return
    if (effect.visible && !(field in node.boundVariables))
      uses.push({ node, field, color: effect.color })
  })
  return uses
}

/**
 * Greys: grey text goes to contrast, which dark mode turns as well; grey backgrounds and lines go
 * to dark mode alone. Returns the paints taken.
 */
function collectGreys(collector: Collector, uses: PaintUse[]): Set<PaintUse> {
  const taken = new Set<PaintUse>()
  for (const use of uses) {
    const { node, field, color } = use
    if (field.startsWith('effects/')) continue
    const text = node.type === 'TEXT' && field.startsWith('fills/')
    // Pale tints of the accent behind text stay with the accent rather than turn dark.
    if (oklch(color).c >= (text ? GREY_CHROMA : ACCENT_TINT_CHROMA)) continue
    const kind = text ? 'contrast' : 'dark'
    collector.add(kind, colorToHex8(color), color, { nodeId: node.id, field })
    taken.add(use)
  }
  return taken
}

/**
 * The accent is the hue vivid paints share most; every paint near that hue moves with it, its
 * pale tints included, so a button, its hover shade and the badge behind it stay together.
 */
function collectAccent(collector: Collector, uses: PaintUse[]) {
  const tinted = uses
    .map((use) => ({ ...use, lch: oklch(use.color) }))
    .filter((use) => use.lch.c >= ACCENT_TINT_CHROMA)
  const vivid = tinted.filter((use) => use.lch.c >= ACCENT_CHROMA)
  if (vivid.length === 0) return
  const main = vivid.reduce(
    (best, use) => {
      const near = vivid.filter(
        (other) => hueDistance(other.lch.h, use.lch.h) <= ACCENT_HUE_SPREAD
      ).length
      return near > best.near ? { hue: use.lch.h, near } : best
    },
    { hue: 0, near: 0 }
  )
  for (const use of tinted) {
    if (hueDistance(use.lch.h, main.hue) > ACCENT_HUE_SPREAD) continue
    collector.add('accent', colorToHex8(use.color), use.color, {
      nodeId: use.node.id,
      field: use.field
    })
  }
}

/**
 * What tweaks an artboard can have: for each kind, the distinct values its layers draw and the
 * fields drawing each one. Fields already bound to a variable keep their variable.
 */
export function planTweaks(graph: SceneGraph, artboardId: string): PlannedTweak[] {
  const collector = new Collector()
  const uses: PaintUse[] = []
  for (const node of tweakableNodes(graph, artboardId)) {
    collectLengths(collector, node)
    uses.push(...paintUses(node))
  }
  const grey = collectGreys(collector, uses)
  collectAccent(
    collector,
    uses.filter((use) => !grey.has(use))
  )
  return collector.plan()
}
