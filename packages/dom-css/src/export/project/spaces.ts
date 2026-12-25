import { attributeWords } from '../markup-text'
import { isBlank, plainValue } from './nodes'
import type { ProjectElement, ProjectNode } from './types'

/** A declaration that has spaces between elements show, line breaks included. */
const KEEPS = /white-space(?:-collapse)?\s*:\s*(?:pre|break-spaces|preserve)/
/** A rule that says so, with nothing but its selector and its own declarations. */
export const RULE = /([^{};]+)\{([^{}]*)\}/g
/** Tailwind's classes for it. */
const UTILITY = /whitespace-(?:pre|break-spaces)|white-space:/
const TAGS = new Set(['pre', 'textarea'])

/** The names a selector's last part goes by: a tag, or a class with its dot. */
export function namesOf(selector: string): string[] {
  const last =
    selector
      .trim()
      .split(/[\s>+~]+/)
      .at(-1) ?? ''
  const plain = last.replaceAll(/\[[^\]]*\]|::?[\w-]+(?:\([^)]*\))?/g, '')
  return (
    plain.match(/\.(?:\\.|[\w-])+|^[a-z][\w-]*/gi)?.map((name) => name.replaceAll('\\', '')) ?? []
  )
}

/**
 * Which elements show the spaces between what they hold. Anywhere else, a line break and any
 * number of spaces draw the same as one, so markup can be laid out to be read.
 */
export class ShownSpaces {
  /** Whether some rule about it could be for any element. */
  readonly everywhere: boolean
  readonly #names = new Set(TAGS)

  constructor(sheets: readonly string[]) {
    let everywhere = false
    for (const css of new Set(sheets))
      for (const [, selectors, declarations] of css.matchAll(RULE)) {
        if (!KEEPS.test(declarations)) continue
        for (const selector of selectors.split(',')) {
          const names = namesOf(selector)
          if (names.length === 0) everywhere = true
          for (const name of names) this.#names.add(name)
        }
      }
    this.everywhere = everywhere
  }

  #shownIn({ tag, attributes }: ProjectElement): boolean {
    const classes = plainValue(attributes.class) ?? ''
    return (
      this.#names.has(tag) ||
      KEEPS.test(plainValue(attributes.style) ?? '') ||
      UTILITY.test(classes) ||
      attributeWords(classes).some((name) => this.#names.has(`.${name}`))
    )
  }

  /** Marks the elements whose spaces show, and has those between others be one, or a line break. */
  settle(nodes: readonly ProjectNode[]): void {
    if (this.everywhere) return
    for (const node of nodes) {
      if (node.type === 'text' && isBlank(node))
        node.text = '\n'.repeat(Math.min(2, node.text.split('\n').length - 1)) || ' '
      if (node.type !== 'element') continue
      if (this.#shownIn(node)) node.keepsSpaces = true
      else this.settle(node.children)
    }
  }
}
