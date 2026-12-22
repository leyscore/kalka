import { sum, sumBy } from 'es-toolkit/math'

import type { SceneNode } from '@kalka/scene-graph'

import {
  isContainer,
  isFlex,
  type Axis,
  type Check,
  type Subject
} from '#core/tools/describe/subject'

/** What goes wrong inside a flex container; these checks are only run on one. */

const px = (length: number): string => `${Math.round(length)}px`

const room = (layer: SceneNode, axis: Axis): number => layer[axis.side] - axis.padding(layer)

/** Whether the container is as long as its own parent, so hugging does not shrink it. */
function spansParent({ layer, graph, main }: Subject): boolean {
  const parent = layer.parentId ? graph.getNode(layer.parentId) : undefined
  const length = parent?.[main.side] ?? 0
  return length > 0 && Math.abs(layer[main.side] - length) < 2
}

/** Whether a parent gives the container its length, whatever its own sizing says. */
const isSizedByParent = (subject: Subject): boolean =>
  subject.layer.layoutGrow > 0 ||
  subject.layer.layoutAlignSelf === 'STRETCH' ||
  spansParent(subject)

export const wrapWithoutRowGap: Check = function* ({ layer, flow }) {
  if (layer.layoutWrap !== 'WRAP' || layer.counterAxisSpacing > 0 || flow.length < 2) return
  yield {
    severity: 'warning',
    message: `"${layer.name}" uses wrap but no rowGap — rows stick together`,
    suggestion: 'Add rowGap={8}'
  }
}

export const idleJustifyBetween: Check = function* (subject) {
  const { layer, flow } = subject
  if (layer.primaryAxisAlign !== 'SPACE_BETWEEN') return
  const start = `justify="between" on "${layer.name}"`
  if (flow.length < 2) {
    yield {
      severity: 'warning',
      message: `${start} but only ${flow.length} child — needs ≥2`,
      suggestion: 'Use justify="center" or "start"'
    }
  }
  if (layer.primaryAxisSizing === 'HUG' && !spansParent(subject)) {
    yield {
      severity: 'warning',
      message: `${start} with HUG sizing — no effect when parent shrinks to fit`,
      suggestion: 'Set a fixed size or use w="fill"'
    }
  }
}

export const idleStretch: Check = function* ({ layer, flow, cross: { side } }) {
  if (layer.counterAxisAlign !== 'STRETCH' || flow.length === 0) return
  if (!flow.every((child) => child.layoutAlignSelf === 'AUTO' && child[side] > 0)) return
  yield {
    severity: 'warning',
    message: `items="stretch" on "${layer.name}" but all children have fixed ${side} — stretch ignored`,
    suggestion: 'Remove fixed sizes or change items to "center"/"start"'
  }
}

export const packedAtStart: Check = function* ({ layer, flow, main }) {
  if (flow.length < 3 || layer.primaryAxisAlign !== 'MIN' || layer.itemSpacing !== 0) return
  const lengths = flow.map((child) => child[main.side])
  if (lengths.some((length) => Math.abs(length - lengths[0]) >= 2)) return
  if (sum(lengths) >= room(layer, main) * 0.7) return
  yield {
    severity: 'warning',
    message: `${flow.length} equal children packed at start with no gap in "${layer.name}"`,
    suggestion: 'Add justify="between" or gap={N}'
  }
}

export const turnedDivider: Check = function* ({ layer, flow }) {
  const row = layer.layoutMode === 'HORIZONTAL'
  for (const { type, name, width, height } of flow) {
    if (type !== 'RECTANGLE') continue
    if (!row && width <= 2 && height > 10) {
      yield {
        severity: 'warning',
        message: `Vertical divider "${name}" inside column layout`,
        suggestion: 'Move to a flex="row" container or change to horizontal divider'
      }
    }
    if (row && height <= 2 && width > 10) {
      yield {
        severity: 'warning',
        message: `Horizontal divider "${name}" inside row layout`,
        suggestion: 'Move to a flex="col" container'
      }
    }
  }
}

export const growInHug: Check = function* (subject) {
  const { layer, flow } = subject
  if (layer.primaryAxisSizing !== 'HUG' || isSizedByParent(subject)) return
  for (const { name, layoutGrow } of flow) {
    if (layoutGrow <= 0) continue
    yield {
      severity: 'warning',
      message: `"${name}" grow=${layoutGrow} inside HUG parent "${layer.name}"`,
      suggestion: 'Set parent to fixed size, or remove grow'
    }
  }
}

export const growOverSize: Check = function* ({ flow, main: { side } }) {
  for (const child of flow) {
    const length = child[side]
    // 100 is the size a layer is created at, so nobody chose it.
    if (child.layoutGrow <= 0 || isFlex(child) || length <= 0 || length === 100) continue
    yield {
      // An icon keeps its drawing size however wide its box gets.
      severity: side === 'width' && /icon/i.test(child.name) ? 'info' : 'warning',
      message: `"${child.name}" has fixed ${side}=${length} and grow=${child.layoutGrow} — grow overrides`,
      suggestion: 'Remove the fixed size or remove grow'
    }
  }
}

export const spilledContent: Check = function* ({ graph, flow, main: { side } }) {
  for (const child of flow) {
    if (child.clipsContent || child[side] <= 0) continue
    for (const inner of graph.getChildren(child.id)) {
      if (!inner.visible || inner[side] <= child[side] + 1) continue
      yield {
        severity: 'error',
        message: `"${inner.name}" (${px(inner[side])}) overflows "${child.name}" (${px(child[side])})`,
        suggestion: `Reduce size or add overflow="hidden" on "${child.name}"`
      }
    }
  }
}

export const tooManyChildren: Check = function* ({ layer, flow, main }) {
  if (layer.primaryAxisSizing !== 'FIXED' || layer.clipsContent) return
  const gaps = Math.max(0, flow.length - 1) * layer.itemSpacing
  const available = room(layer, main) - gaps
  const needed = sumBy(flow, (child) => child[main.side])
  if (needed <= available + 1) return
  const direction = main.side === 'width' ? 'horizontal' : 'vertical'
  yield {
    severity: 'warning',
    message: `Children total ${px(needed)} > available ${px(available)} on ${direction} axis`,
    suggestion: 'Use grow/fill, reduce sizes, or set overflow="hidden"'
  }
}

export const collapsedHug: Check = function* (subject) {
  const { layer, flow, cross } = subject
  if (flow.length === 0) return
  const allGrow = flow.every(({ layoutGrow }) => layoutGrow > 0)
  if (allGrow && layer.primaryAxisSizing === 'HUG' && !isSizedByParent(subject)) {
    yield {
      severity: 'error',
      message: `"${layer.name}" is HUG but all children use grow — collapses to zero`,
      suggestion: 'Give at least one child a fixed size, or set parent to fixed'
    }
  }
  if (layer.counterAxisSizing !== 'HUG') return
  const stretching = new Set(
    layer.counterAxisAlign === 'STRETCH' ? ['STRETCH', 'AUTO'] : ['STRETCH']
  )
  const empty = flow.every(
    (child) => stretching.has(child.layoutAlignSelf) && child[cross.side] <= 0
  )
  if (!empty) return
  yield {
    severity: 'error',
    message: `"${layer.name}" is HUG on cross axis but all children stretch — collapses`,
    suggestion: 'Give at least one child a fixed cross-axis size'
  }
}

export const wideAcross: Check = function* ({ layer, flow, cross }) {
  if (layer.clipsContent) return
  const available = room(layer, cross)
  for (const child of flow) {
    const length = child[cross.side]
    if (child.layoutAlignSelf === 'STRETCH' || length <= available + 1) continue
    yield {
      severity: 'warning',
      message: `"${child.name}" ${px(length)} on cross axis, parent has ${px(available)}`,
      suggestion: 'Reduce size, use fill, or set overflow="hidden"'
    }
  }
}

export const oddSibling: Check = function* ({ layer, flow, cross: { side } }) {
  const siblings = flow.filter(isContainer)
  if (siblings.length < 2 || layer.counterAxisAlign === 'CENTER') return
  const lengths = siblings.map((sibling) => sibling[side]).sort((one, other) => one - other)
  const usual = lengths[Math.floor(lengths.length / 2)]
  for (const sibling of siblings) {
    if (Math.abs(sibling[side] - usual) <= 2) continue
    yield {
      severity: 'info',
      message: `"${sibling.name}" is ${px(sibling[side])} ${side} while siblings are ~${px(usual)}`,
      suggestion: `Check text overflow inside "${sibling.name}"`
    }
  }
}

/** A nested container that hugs its content along the parent while far shorter than the parent. */
function isShrunken(child: SceneNode, { layer, main, cross }: Subject): boolean {
  if (!isFlex(child) || child.layoutGrow > 0 || child.childIds.length === 0) return false
  const sizing = main.side === 'width' ? child.primaryAxisSizing : child.counterAxisSizing
  if (sizing === 'FIXED') return false
  const fillsAcross = Math.abs(child[cross.side] - room(layer, cross)) < 2
  const length = child[main.side]
  return !fillsAcross && length > 0 && length < layer[main.side] * 0.3
}

export const shrunkenFlex: Check = function* (subject) {
  const { layer, flow } = subject
  if (layer.primaryAxisAlign !== 'MIN' || layer.layoutWrap === 'WRAP') return
  // Next to a sibling that grows, staying small is the point.
  if (flow.some(({ layoutGrow }) => layoutGrow > 0)) return
  for (const child of flow) {
    if (!isShrunken(child, subject)) continue
    yield {
      severity: 'warning',
      message: `Nested flex "${child.name}" may collapse — no fill or grow in "${layer.name}"`,
      suggestion: 'Add w="fill" or grow={1}'
    }
  }
}
