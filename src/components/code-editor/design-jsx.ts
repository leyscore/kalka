import { autocompletion, type Completion, type CompletionSource } from '@codemirror/autocomplete'
import { syntaxTree } from '@codemirror/language'
import { linter, type Diagnostic, type LintSource } from '@codemirror/lint'
import type { Extension } from '@codemirror/state'

import { DESIGN_JSX_ELEMENTS, DESIGN_JSX_HELPERS, DESIGN_JSX_PROPERTIES } from '@kalka/design-jsx'

const elements = new Set(DESIGN_JSX_ELEMENTS.map(({ name }) => name))
const helpers = new Set(DESIGN_JSX_HELPERS.map(({ name }) => name))
const properties = new Set(DESIGN_JSX_PROPERTIES.map(({ name }) => name))

function completion(label: string): Completion {
  if (elements.has(label)) return { label, type: 'class' }
  return { label, type: helpers.has(label) ? 'function' : 'property' }
}
const inTag = [...elements, ...properties].map(completion)
const inExpression = Array.from(helpers, completion)

/** Offers elements and properties inside a tag, and paint and effect helpers elsewhere. */
const complete: CompletionSource = (context) => {
  const { state, pos } = context
  const word = context.matchBefore(/\w*$/)
  if (!word || (!word.text && !context.explicit)) return null
  const line = state.doc.lineAt(pos)
  const before = line.text.slice(0, pos - line.from)
  const options = before.lastIndexOf('<') > before.lastIndexOf('>') ? inTag : inExpression
  return { from: word.from, options }
}

const COMPONENT = /\b(?:const|let|var|function)\s+([A-Z][\w$]*)/g
const TAGS = new Set(['JSXOpenTag', 'JSXSelfClosingTag', 'JSXCloseTag'])

/** Reports broken syntax, and elements and properties that Design JSX does not have. */
const lint: LintSource = ({ state }) => {
  const code = state.doc.toString()
  const components = new Set(Array.from(code.matchAll(COMPONENT), ([, name]) => name))
  const problems: Diagnostic[] = []
  syntaxTree(state).iterate({
    enter({ name: kind, type, from, to, node }) {
      if (type.isError) {
        const message = 'Invalid JSX syntax.'
        problems.push({ from, to: Math.max(from + 1, to), severity: 'error', message })
        return
      }
      if (kind !== 'JSXIdentifier') return
      const name = code.slice(from, to)
      const parent = node.parent?.name ?? ''
      let message = ''
      if (parent === 'JSXAttribute') {
        if (!properties.has(name)) message = `Unknown Kalka property “${name}”.`
      } else if (TAGS.has(parent) && /^[A-Z]/.test(name)) {
        const known = elements.has(name) || components.has(name)
        if (!known) message = `Unknown Kalka element <${name}>.`
      }
      if (message) problems.push({ from, to, severity: 'warning', message })
    }
  })
  return problems
}

/** Completions and checks for Design JSX, on top of the JavaScript language. */
export function designJSX(): Extension {
  return [autocompletion({ override: [complete] }), linter(lint)]
}
