import { expect, test } from 'bun:test'

import { fillVariables } from '#dom-css/runtime/measure/settle'
import type { DesignElement } from '#dom-css/types'

/** What `written` becomes in a page that sets --amber and --line. */
function filled(written: string) {
  const set: Record<string, string> = { '--amber': ' #e3a154', '--line': 'rgb(42, 42, 46)' }
  const element = { inlineStyle: { background: written } } as unknown as DesignElement
  fillVariables(element, {
    getPropertyValue: (name: string) => set[name] ?? ''
  } as CSSStyleDeclaration)
  return element.inlineStyle?.background
}

test('fills in the variables that the page sets', () => {
  expect(filled('linear-gradient(var(--amber), var(--none, var(--line)))')).toBe(
    'linear-gradient(#e3a154, var(--none, rgb(42, 42, 46)))'
  )
  expect(filled('var(--amber, var(--none, red))')).toBe('#e3a154')
})

test('leaves the others as written, for the document to set', () => {
  const written = [
    'var(--color-accent, #2f5bea)',
    'var(--none)',
    'color-mix(in oklab, var(--color-accent, #2f5bea) 60%, var(--color-ink, #141413))',
    'var(--one, var(--two, calc(1px + 2px)))'
  ]
  expect(written.map(filled)).toEqual(written)
})
