import * as built from '../dist/index.js'

/** The built package, as someone who installs it gets it. */
const card = built.node('frame', { name: 'Card', children: built.Text({ children: 'Hello' }) })
const isWhole = built.isTreeNode(card) && card.children.length === 1
if (!isWhole) throw new Error('The built design JSX package does not build trees')
if (!built.JSX_REFERENCE.includes('`Frame`'))
  throw new Error('The built design JSX package is missing its reference')
