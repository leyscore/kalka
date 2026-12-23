import type { InterVersion, NodeFields, SceneGraph, SceneNode } from '@kalka/scene-graph'

import { DEFAULT_FONT_FAMILY } from '#core/constants'
import { cssFontFamily } from '#core/text/inter'
import { collectNodeFontFaces } from '#core/text/requirements'

import { fontManager, type FontManager } from './manager'
import type { FontLoadedSource, FontUnavailableReason } from './sources'

/** `substituted` draws with another face, and `unresolved` with none yet. */
export type FontFaceStatus = 'available' | 'substituted' | 'unresolved'

/** The layers that use a face. */
interface FaceUsers {
  nodeIds: string[]
  nodeNames: string[]
}

export interface DocumentFontFaceStatus extends FaceUsers {
  family: string
  style: string
  status: FontFaceStatus
  source: FontLoadedSource | null
  substituteFamily: string | null
  /** What the host said kept it from loading, if anything. */
  reason: FontUnavailableReason | null
}

export interface DocumentFontStatus {
  /** Whether every face is the one the document asks for. */
  faithful: boolean
  faces: DocumentFontFaceStatus[]
  /** The faces that are not. */
  issues: DocumentFontFaceStatus[]
}

/** The faces one text layer uses, as Kalka loads them. */
interface NodeFaces {
  name: string
  faces: ReturnType<typeof collectNodeFontFaces>
  /** The same for two layers using the same faces. */
  key: string
}

/** The fields of a text layer `nodeFaces` reads. */
const FACE_FIELDS = ['type', 'name', 'fontFamily', 'fontWeight', 'italic', 'styleRuns'] as const

type FaceFields = NodeFields<(typeof FACE_FIELDS)[number]>

/** The faces of the texts in one face throughout, as most are, kept while many are read. */
type PlainFaces = Map<string, Omit<NodeFaces, 'name'>>

function readFaces(node: FaceFields, interVersion: InterVersion, plain: PlainFaces): NodeFaces {
  if (node.styleRuns.length > 0) return nodeFaces(node, interVersion)
  const named = `${node.fontFamily}\0${node.fontWeight}\0${node.italic}`
  let known = plain.get(named)
  if (!known) {
    known = nodeFaces(node, interVersion)
    plain.set(named, known)
  }
  return { name: node.name, faces: known.faces, key: known.key }
}

function nodeFaces(node: FaceFields, interVersion: InterVersion): NodeFaces {
  const faces = collectNodeFontFaces(node, interVersion)
  const key = faces.map(({ family, style }) => `${family}\0${style}`).join('\n')
  return { name: node.name, faces, key }
}

function* pageTexts(
  graph: SceneGraph,
  rootIds: readonly string[]
): Generator<[id: string, NodeFaces]> {
  const plain: PlainFaces = new Map()
  for (const rootId of rootIds) {
    const texts = graph.idsOfType(graph.idsInside(rootId), 'TEXT')
    for (const node of graph.readNodeFields(texts, FACE_FIELDS))
      yield [node.id, readFaces(node, graph.interVersion, plain)]
  }
}

/** How a face is drawn: with itself, another style of its family, or Inter. */
function drawnWith(
  family: string,
  style: string,
  manager: FontManager
): Pick<DocumentFontFaceStatus, 'status' | 'source' | 'substituteFamily' | 'reason'> {
  const source = manager.loadedFontSource(family, style)
  if (source) return { status: 'available', source, substituteFamily: null, reason: null }
  const inter = manager.loadedFontSource(DEFAULT_FONT_FAMILY, 'Regular') && DEFAULT_FONT_FAMILY
  const substituteFamily = manager.isLoaded(family) ? cssFontFamily(family) : inter
  return {
    status: substituteFamily ? 'substituted' : 'unresolved',
    source: null,
    substituteFamily,
    reason: manager.unavailableReason(family, style)
  }
}

function statusOf(
  texts: Iterable<[id: string, NodeFaces]>,
  manager: FontManager
): DocumentFontStatus {
  const uses = new Map<
    string,
    { family: string; style: string; ids: string[]; names: Set<string> }
  >()
  for (const [id, { name, faces }] of new Map(texts)) {
    for (const { family, style } of faces) {
      const key = `${family}\0${style}`
      const use = uses.get(key) ?? { family, style, ids: [], names: new Set() }
      uses.set(key, use)
      use.ids.push(id)
      use.names.add(name)
    }
  }
  const faces = Array.from(uses.values(), ({ family, style, ids, names }) => ({
    family: cssFontFamily(family),
    style,
    ...drawnWith(family, style, manager),
    nodeIds: ids,
    nodeNames: [...names]
  })).sort((a, b) => a.family.localeCompare(b.family) || a.style.localeCompare(b.style))
  const issues = faces.filter(({ status }) => status !== 'available')
  return { faithful: issues.length === 0, faces, issues }
}

/** Whether the text under some layers draws with the fonts it asks for. */
export function documentFontStatus(
  graph: SceneGraph,
  rootIds: string | readonly string[],
  manager: FontManager = fontManager
): DocumentFontStatus {
  return statusOf(pageTexts(graph, typeof rootIds === 'string' ? [rootIds] : rootIds), manager)
}

/**
 * The faces a page's text uses, kept current one layer at a time, so an edit to one text costs
 * that text rather than a walk of the page. Gives the same status as {@link documentFontStatus}.
 */
export class PageFontUses {
  readonly #texts: Map<string, NodeFaces>

  constructor(
    private readonly graph: SceneGraph,
    readonly pageId: string
  ) {
    this.#texts = new Map(pageTexts(graph, [pageId]))
  }

  /**
   * Reads one layer again, after it was created, changed or deleted. True when what it adds to
   * the status changed: its faces, its name, or whether it is on the page at all.
   */
  update(nodeId: string): boolean {
    const node = this.graph.getNode(nodeId)
    if (node?.type !== 'TEXT' || !this.#isOnPage(node)) return this.#texts.delete(nodeId)
    const before = this.#texts.get(nodeId)
    const after = nodeFaces(node, this.graph.interVersion)
    this.#texts.set(nodeId, after)
    return before?.key !== after.key || before.name !== after.name
  }

  /**
   * Reads layers that were loaded together: `parentIds` are the layers they were added to, and
   * the others are inside them. True when they add faces to the status.
   */
  load(nodeIds: readonly string[], parentIds: readonly string[]): boolean {
    const texts = this.graph.idsOfType(nodeIds, 'TEXT')
    const ids = parentIds.every((id) => this.#holds(id)) ? texts : this.#among(texts, nodeIds)
    const plain: PlainFaces = new Map()
    for (const node of this.graph.readNodeFields(ids, FACE_FIELDS))
      this.#texts.set(node.id, readFaces(node, this.graph.interVersion, plain))
    return ids.length > 0
  }

  status(manager: FontManager = fontManager): DocumentFontStatus {
    return statusOf(this.#texts, manager)
  }

  #isOnPage(node: SceneNode): boolean {
    return node.parentId !== null && this.#holds(node.parentId)
  }

  /** The texts on the page, where the layers `loaded` with them are spread over several. */
  #among(texts: readonly string[], loaded: readonly string[]): string[] {
    const nodes = this.graph.readNodeFields(loaded, ['parentId'])
    const parents = new Map(nodes.map(({ id, parentId }) => [id, parentId]))
    // What is on the page, by layer, as many texts share their ancestors.
    const onPage = new Map<string, boolean>([[this.pageId, true]])
    const isOnPage = (id: string): boolean => {
      let answer = onPage.get(id)
      if (answer === undefined) {
        // Until answered, so parents in a loop in bad data end there.
        onPage.set(id, false)
        const parentId = parents.has(id) ? parents.get(id) : this.graph.getNode(id)?.parentId
        answer = !!parentId && isOnPage(parentId)
        onPage.set(id, answer)
      }
      return answer
    }
    return texts.filter(isOnPage)
  }

  /** Whether a layer is the page or somewhere in it. */
  #holds(nodeId: string): boolean {
    for (let id: string | null = nodeId; id; id = this.graph.getNode(id)?.parentId ?? null)
      if (id === this.pageId) return true
    return false
  }
}
