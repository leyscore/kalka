import { linter, type Diagnostic } from '@codemirror/lint'
import { StateEffect, StateField, type EditorState, type Extension } from '@codemirror/state'
import { groupBy, uniqBy } from 'es-toolkit/array'

import { designJSXPropertyNames } from '@kalka/design-jsx'

import type { LayerIssue } from '@/app/code/layers/issues'

import { layerLinkConfig, linkedElements, relinks, type LinkedElement } from './links'
import { staleCode } from './stale'
import { attributeName, tagAt } from './syntax'

export const setLayerIssues = StateEffect.define<readonly LayerIssue[]>()

/** The issues of each layer that has any. */
const layerIssues = StateField.define<ReadonlyMap<string, LayerIssue[]>>({
  create: () => new Map(),
  update(current, { effects }) {
    for (const effect of effects) {
      if (!effect.is(setLayerIssues)) continue
      return new Map(Object.entries(groupBy(effect.value, ({ nodeId }) => nodeId)))
    }
    return current
  }
})

/** The attribute that causes an issue: the first of `props` on the element's own tag. */
function causeOf(state: EditorState, element: LinkedElement, props: readonly string[]) {
  const attributes = tagAt(state, element.name)?.getChildren('JSXAttribute') ?? []
  const byName = new Map(attributes.map((node) => [attributeName(state, node), node]))
  // `width` for `w` is the same property under another name.
  const written = props
    .flatMap((prop) => designJSXPropertyNames(prop))
    .find((name) => byName.has(name))
  return written === undefined ? undefined : byName.get(written)
}

function issueDiagnostics(state: EditorState): Diagnostic[] {
  const issues = state.field(layerIssues)
  if (issues.size === 0) return []
  const diagnostics = state.field(linkedElements).flatMap((element) =>
    element.layerIds
      .flatMap((layerId) => issues.get(layerId) ?? [])
      .map(({ severity, message, props }): Diagnostic => {
        const { from, to } = causeOf(state, element, props) ?? element.name
        return { from, to, severity, message }
      })
  )
  // Layers repeated from one element, such as a component used twice, report once.
  return uniqBy(diagnostics, ({ from, to, message }) => `${from}:${to}:${message}`)
}

function staleDiagnostics(state: EditorState): Diagnostic[] {
  const explain = state.facet(layerLinkConfig)?.staleMessage
  if (!explain) return []
  return state
    .field(staleCode)
    .map((stale) => ({
      from: stale.from,
      to: stale.to,
      severity: 'info' as const,
      message: explain(stale)
    }))
    .filter(({ message }) => message)
}

/**
 * Underlines code whose layers have design issues, on the attribute that causes them, and code
 * whose layers changed on the canvas since it was written.
 */
export function layerDiagnostics(): Extension {
  return [
    layerIssues,
    staleCode,
    linter(({ state }) => [...issueDiagnostics(state), ...staleDiagnostics(state)], {
      delay: 0,
      needsRefresh: ({ transactions, startState, state }) =>
        startState.field(staleCode) !== state.field(staleCode) ||
        transactions.some(({ effects }) =>
          effects.some((effect) => effect.is(setLayerIssues) || relinks(effect))
        )
    })
  ]
}
