import { createRenderer } from 'vue'

/** A node of a tree without a browser: Vue moves it around, and tests read its text. */
export class TreeNode {
  parent: TreeNode | null = null
  readonly children: TreeNode[] = []

  constructor(private own = '') {}

  /** What it shows, that of the nodes in it included. */
  get text(): string {
    return this.own + this.children.map((child) => child.text).join('')
  }

  set text(text: string) {
    for (const child of this.children.splice(0)) child.parent = null
    this.own = text
  }

  get next(): TreeNode | null {
    const siblings = this.parent?.children ?? []
    return siblings[siblings.indexOf(this) + 1] ?? null
  }

  leave() {
    const siblings = this.parent?.children
    siblings?.splice(siblings.indexOf(this), 1)
    this.parent = null
  }

  enter(parent: TreeNode, before?: TreeNode | null) {
    this.leave()
    const at = before ? parent.children.indexOf(before) : parent.children.length
    parent.children.splice(at, 0, this)
    this.parent = parent
  }
}

const write = (node: TreeNode, text: string) => {
  node.text = text
}

/** Renders components into {@link TreeNode}s, for tests of when they update. */
export const treeRenderer = createRenderer<TreeNode, TreeNode>({
  createElement: () => new TreeNode(),
  createText: (text) => new TreeNode(text),
  // Vue marks empty places with comments, which show nothing.
  createComment: () => new TreeNode(),
  insert: (node, parent, before) => node.enter(parent, before),
  remove: (node) => node.leave(),
  setText: write,
  setElementText: write,
  parentNode: (node) => node.parent,
  nextSibling: (node) => node.next,
  patchProp: () => undefined
})
