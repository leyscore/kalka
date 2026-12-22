import { createRenderer } from 'vue'

/** What a component renders to when there is no page: elements, texts and comments all alike. */
export type HostNode = { text: string; parent: HostNode | null; children: HostNode[] }

export const hostNode = (text = ''): HostNode => ({ text, parent: null, children: [] })

function detach(node: HostNode): void {
  const siblings = node.parent?.children ?? []
  if (siblings.includes(node)) siblings.splice(siblings.indexOf(node), 1)
  node.parent = null
}

/** Puts a node in `parent`, before `next` when that is there and last otherwise. */
function attach(node: HostNode, parent: HostNode, next?: HostNode | null): void {
  detach(node)
  const { children } = parent
  const place = next && children.includes(next) ? children.indexOf(next) : children.length
  children.splice(place, 0, node)
  node.parent = parent
}

const write = (node: HostNode, text: string) => {
  node.text = text
}
const nothing = () => undefined

/** A Vue renderer that draws into plain objects. */
export const createTestRenderer = () =>
  createRenderer<HostNode, HostNode>({
    createElement: () => hostNode(),
    createText: hostNode,
    createComment: hostNode,
    insert: attach,
    remove: detach,
    setText: write,
    setElementText: write,
    parentNode: ({ parent }) => parent,
    nextSibling: (node) => node.parent?.children[node.parent.children.indexOf(node) + 1] ?? null,
    patchProp: nothing,
    setScopeId: nothing,
    querySelector: () => null,
    // Compiled templates hand over what never changes as one piece of HTML.
    insertStaticContent(html, parent, next) {
      const piece = hostNode(html)
      attach(piece, parent, next)
      return [piece, piece]
    }
  })
