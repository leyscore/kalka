import type { SyntaxNode } from '@lezer/common'

import { designJSXParser } from './parser'

/** One attribute of an element as it is written, such as `w={320}`. */
export interface JSXAttributeSource {
  name: string
  source: string
}

/** An element with these attributes, for reading them on their own. */
export const elementWith = (attributes: string): string => `<Frame ${attributes} />`

/**
 * Takes the attributes of an element, such as `w={200} bg="#FF0000"`, apart. Throws when they
 * are not valid, and on `{...spread}`, which does not say what it sets.
 */
export function parseJSXAttributes(source: string): JSXAttributeSource[] {
  const element = elementWith(source)
  const attributes: JSXAttributeSource[] = []
  const text = (node: SyntaxNode) => element.slice(node.from, node.to)
  const visit = (node: SyntaxNode): void => {
    const isAttribute = node.name === 'JSXAttribute'
    const name = isAttribute ? node.firstChild : null
    if (
      node.type.isError ||
      node.name === 'JSXSpreadAttribute' ||
      (isAttribute && name?.name !== 'JSXIdentifier')
    )
      throw new SyntaxError(`Invalid JSX attributes: ${source}`)
    if (name) attributes.push({ name: text(name), source: text(node) })
    else for (let child = node.firstChild; child; child = child.nextSibling) visit(child)
  }
  visit(designJSXParser.parse(element).topNode)
  return attributes
}
