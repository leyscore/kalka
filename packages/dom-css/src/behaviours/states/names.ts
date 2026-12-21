import { claimName } from '#dom-css/names'
import { kebabCase, trim } from 'es-toolkit/string'

import type { StateElement, StateStyles } from './types'

/** `text` as a CSS identifier. `fallback` stands in, or in front, when it cannot open one. */
export function cssName(text: string, fallback: string): string {
  // Only basic Latin is kept: a Cyrillic name comes out as nothing but the dashes between words.
  const latin = kebabCase(text).replaceAll(/[^a-z0-9-]/g, '')
  const name = trim(latin.replaceAll(/-{2,}/g, '-'), '-')
  if (/^[a-z]/.test(name)) return name
  return name ? `${fallback}-${name}` : fallback
}

/** The attribute a generated component keeps a prop in when Reka and Radix have none for it. */
export function propAttribute(name: string): string {
  return `data-${cssName(name, 'prop')}`
}

/**
 * Gives every layer a class people can read: `button` for a set called Button, `button__label` for
 * its Label, and `button__label-2` for the next layer of that name.
 */
export function layerClassNames({ name, root }: StateStyles): Map<StateElement, string> {
  const block = cssName(name, 'component')
  const taken = new Set([block])
  const classes = new Map([[root, block]])
  const nameInside = (parent: StateElement) => {
    for (const layer of parent.children) {
      if (layer.type === 'text') continue
      const wanted = `${block}__${cssName(layer.name, 'layer')}`
      classes.set(layer, claimName(wanted, taken, { separator: '-' }))
      nameInside(layer)
    }
  }
  nameInside(root)
  return classes
}
