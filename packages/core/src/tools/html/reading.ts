import { isEqual, omit } from 'es-toolkit'

import {
  mayShowAtRest,
  pageWidths,
  readingWritten,
  WRITTEN_PAGE_CSS,
  writtenMarkup,
  type SceneGraph,
  type SceneNode,
  type WrittenHTML
} from '@kalka/scene-graph'

import { addDrawing } from '#core/tools/html/drawing'
import { asOnePage, KEPT_PAGE_CSS, needsBody, styleSheets } from '#core/tools/html/page-css'
import { copySubtree } from '#core/tools/html/subtree'
import { nameTexts } from '#core/tools/html/texts'

/** What a browser makes of a page's code. */
export interface CodeReading {
  graph: SceneGraph
  root: SceneNode
}

/** What says where a layer is among the others, not what it is like. */
const TREE_FIELDS = ['id', 'parentId', 'childIds'] as const

/**
 * Reads the code of an artboard, which is one element of it or the page around several, as it is
 * read when it is first written; null for an empty page. Code read for the first time does not
 * say yet which of the two it is.
 */
export async function readCode(
  graph: SceneGraph,
  { width, isElement }: { width: number; isElement?: boolean },
  code: WrittenHTML
): Promise<CodeReading | null> {
  const [{ htmlToSceneGraph }, { parsePageRules }, { resolveHTMLImageReferences }] =
    await Promise.all([
      import('@kalka/dom-css'),
      import('@kalka/dom-css/import'),
      import('#core/tools/html/images')
    ])
  const markup = resolveHTMLImageReferences(graph, writtenMarkup(code, width) ?? code.html, {
    shown: true
  })
  const importHTML = async (html: string) => {
    const page = `<style>${WRITTEN_PAGE_CSS}</style>${html}<style>${KEPT_PAGE_CSS}body>div>*{margin:0!important}</style>`
    const read = await htmlToSceneGraph(page, {
      pageName: 'HTML',
      compute: { windowWidth: width, offline: true },
      addDrawing
    })
    return { read, roots: read.getPages().flatMap((page) => read.getChildren(page.id)) }
  }
  const rules = parsePageRules(styleSheets(markup))
  const whole = () => asOnePage(markup, rules, width)
  let page = await importHTML(isElement === false ? whole() : markup)
  const first = page.roots.at(0)
  if (page.roots.length > 1 || (isElement === undefined && first && needsBody(rules, first)))
    page = await importHTML(whole())
  const root = page.roots.at(0)
  if (!root) return null
  nameTexts(page.read, [root], code)
  return { graph: page.read, root }
}

/** Brings the layers of an artboard from one reading of its code to the next. */
class LayerUpdate {
  readonly made: SceneNode[] = []
  private readonly layers = new Map<number, SceneNode>()
  private readonly known = new Map<number, SceneNode>()
  private readonly gone = new Set<string>()

  constructor(
    private readonly graph: SceneGraph,
    private readonly before: CodeReading,
    private readonly after: CodeReading
  ) {}

  run(artboard: SceneNode): void {
    const { graph, before, after } = this
    for (const [hash, bytes] of after.graph.images) graph.images.set(hash, bytes)
    for (const node of [artboard, ...graph.flattenTree(artboard.id).map((entry) => entry.node)])
      this.index(this.layers, node)
    for (const { node } of before.graph.flattenTree(before.root.id)) {
      this.index(this.known, node)
      const layer = node.writtenElement === null ? undefined : this.layers.get(node.writtenElement)
      if (layer) this.gone.add(layer.id)
    }
    // An artboard that was one element and is now several holds them all, as a page does.
    const same = before.root.writtenElement === after.root.writtenElement
    this.update(artboard, omit(before.root, ['x', 'y']), omit(after.root, ['x', 'y']))
    if (same) this.children(artboard, before.root, after.root)
    else this.rebuild(artboard)
    for (const id of this.gone) if (graph.getNode(id)) graph.deleteNode(id)
  }

  private index(into: Map<number, SceneNode>, node: SceneNode): void {
    if (node.writtenElement !== null && !into.has(node.writtenElement))
      into.set(node.writtenElement, node)
  }

  private rebuild(artboard: SceneNode): void {
    const { graph, after } = this
    for (const child of graph.getChildren(artboard.id)) this.gone.add(child.id)
    for (const child of after.graph.getChildren(after.root.id))
      this.made.push(copySubtree(after.graph, child, graph, artboard.id))
  }

  /** Changes what differs between the readings, so what the code does not say stays. */
  private update(layer: SceneNode, before: Partial<SceneNode>, after: Partial<SceneNode>): void {
    const changes = Object.fromEntries(
      Object.entries(omit(after, TREE_FIELDS)).filter(
        ([field, value]) => !isEqual(value, before[field as keyof SceneNode])
      )
    )
    if (layer.name !== before.name) delete changes.name
    if (Object.keys(changes).length > 0) this.graph.updateNode(layer.id, changes)
  }

  private children(parent: SceneNode, before: SceneNode, after: SceneNode): void {
    const { graph } = this
    const loose = this.looseLayers(parent, before)
    const placed: string[] = []
    for (const child of this.after.graph.getChildren(after.id)) {
      const was = this.counterpart(child, loose)
      if (!was) {
        const made = copySubtree(this.after.graph, child, graph, parent.id)
        this.made.push(made)
        placed.push(made.id)
        continue
      }
      this.gone.delete(was.layer.id)
      this.update(was.layer, was.before, child)
      placed.push(was.layer.id)
    }
    this.place(parent.id, placed)
    for (const { layer } of loose) this.gone.add(layer.id)
    for (const [at, child] of this.after.graph.getChildren(after.id).entries()) {
      const layer = graph.getNode(placed[at])
      const was = child.writtenElement === null ? undefined : this.known.get(child.writtenElement)
      if (layer && was && !this.made.includes(layer)) this.children(layer, was, child)
    }
  }

  /** The layers in `parent` that stand for no element, such as a text beside elements. */
  private looseLayers(parent: SceneNode, before: SceneNode) {
    const layers = this.graph
      .getChildren(parent.id)
      .filter((child) => child.writtenElement === null)
    return this.before.graph
      .getChildren(before.id)
      .filter((child) => child.writtenElement === null)
      .flatMap((child) => {
        const at = layers.findIndex((layer) => layer.type === child.type)
        return at === -1 ? [] : [{ before: child, layer: layers.splice(at, 1)[0] }]
      })
  }

  /** The layer that was there for what `child` is now, taken from `loose` when it is one. */
  private counterpart(
    child: SceneNode,
    loose: { before: SceneNode; layer: SceneNode }[]
  ): { before: SceneNode; layer: SceneNode } | undefined {
    if (child.writtenElement === null) {
      const same = loose.findIndex(({ before }) => before.text === child.text)
      const at = same === -1 ? loose.findIndex(({ before }) => before.type === child.type) : same
      return at === -1 ? undefined : loose.splice(at, 1)[0]
    }
    const before = this.known.get(child.writtenElement)
    const layer = this.layers.get(child.writtenElement)
    return before && layer && before.type === child.type ? { before, layer } : undefined
  }

  /** Puts layers in `parentId` in this order, before those the code says nothing of. */
  private place(parentId: string, ids: readonly string[]): void {
    const { graph } = this
    const wanted = new Set(ids)
    const now = graph.getNode(parentId)?.childIds.filter((id) => wanted.has(id)) ?? []
    if (isEqual(now, ids)) return
    for (const id of ids)
      if (graph.getNode(id)?.parentId !== parentId) graph.reparentNode(id, parentId)
    for (const [at, id] of ids.entries()) graph.reorderChild(id, parentId, at)
  }
}

/**
 * Gives an artboard new code and brings its layers to what a browser makes of it: a layer whose
 * element is still there stays the layer it was, and changes only in what the code changed.
 * Returns the layers made for new elements, or null, changing nothing, for a page with nothing
 * to see, or `outdated` when the artboard's code was edited while this one was read.
 */
export async function readAgain(
  graph: SceneGraph,
  artboard: SceneNode,
  code: WrittenHTML
): Promise<SceneNode[] | 'outdated' | null> {
  const { written } = artboard
  if (!written) return null
  if (code === written) return []
  const { width } = artboard
  return readBetween(graph, artboard, { code: written, width }, { code, width })
}

/**
 * Brings the layers of an artboard that was `from` wide to what the rules of its code for windows
 * of its width make of them. False when none of them changes between the two: nothing has said
 * then how the page is to fit.
 */
export async function readForWidth(
  graph: SceneGraph,
  artboard: SceneNode,
  from: number
): Promise<boolean> {
  const { written, width } = artboard
  if (!written) return false
  const applied = (wide: number) =>
    pageWidths(written).map((widths) =>
      mayShowAtRest({ media: [{ text: '', ...widths }], states: [], pseudo: null }, wide)
    )
  if (isEqual(applied(from), applied(width))) return false
  const now = { code: written, width }
  const made = await readBetween(graph, artboard, { ...now, width: from }, now)
  return made === 'outdated' ? readForWidth(graph, artboard, from) : made !== null
}

/** The code of an artboard, and how wide the artboard is. */
interface Shown {
  code: WrittenHTML
  width: number
}

async function readBetween(
  graph: SceneGraph,
  artboard: SceneNode,
  was: Shown,
  now: Shown
): Promise<SceneNode[] | 'outdated' | null> {
  const { written } = artboard
  const isElement = artboard.writtenElement !== null
  const read = ({ code, width }: Shown) =>
    readCode(graph, { width: Math.max(1, Math.round(width)), isElement }, code)
  const before = await read(was)
  const after = await read(now)
  if (artboard.written !== written) return 'outdated'
  if (!before || !after) return null
  const update = new LayerUpdate(graph, before, after)
  readingWritten(graph, () => {
    update.run(artboard)
    graph.updateNode(artboard.id, { written: now.code })
  })
  return update.made
}
