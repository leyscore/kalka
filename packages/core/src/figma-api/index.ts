import { fromUint8Array, isValid, toUint8Array } from 'js-base64'

import type {
  GroupFitOptions,
  NodeType,
  SceneGraph,
  Variable,
  VariableCollection,
  VariableValue
} from '@kalka/scene-graph'
import { computeImageHash } from '@kalka/scene-graph/images'
import type { Size } from '@kalka/scene-graph/primitives'

import type { SkiaRenderer } from '#core/canvas'
import { groupFitOptions } from '#core/canvas/boolean'
import type { InterfaceTheme } from '#core/constants'
import { wrapNodes } from '#core/editor/structure/container-wrap'
import { ungroupNode } from '#core/editor/structure/group'
import { iconify, type IconProvider } from '#core/icons'
import type { RasterCodec } from '#core/io/formats/raster'
import { SVGDrawing } from '#core/io/formats/svg'
import { reconcileVariableLayouts } from '#core/layout/variables'
import { documentFontStatus, type DocumentFontStatus } from '#core/text/font/status'
import { loadDocumentFont } from '#core/text/prepare'

import type { AgentAnswer, AgentQuestion, PlannedSection } from './agent'
import { combineComponentsAsVariants, componentFromNode, exposeInstanceSwap } from './components'
import { createPluginLayer } from './create'
import type { FigmaFont, FigmaFontName } from './fonts'
import { LAYER, type NodeProxyHost } from './layer'
import type {
  FigmaBooleanOperationNode,
  FigmaComponentNode,
  FigmaComponentSetNode,
  FigmaEllipseNode,
  FigmaFrameNode,
  FigmaGroupNode,
  FigmaLineNode,
  FigmaPolygonNode,
  FigmaRectangleNode,
  FigmaSectionNode,
  FigmaStarNode,
  FigmaTextNode,
  FigmaVectorNode
} from './node-types'
import {
  booleanOperationOf,
  flattenOf,
  nodeIdOf,
  rawNodeOf,
  type BooleanOperationType,
  type FigmaLayer,
  type FigmaParent
} from './operations'
import { setDefaultPageBackground } from './page-backgrounds'
import { startPendingLayout } from './pending-layout'
import { MIXED } from './properties/look'
import { FigmaNodeProxy } from './proxy'
import { prepareSlotWrap } from './slots'
import { FigmaStylesAPI } from './styles'
import type { ExportImageOptions } from './types'
import { FigmaVariablesAPI } from './variables'
import { defaultViewSize, figmaViewport, type FigmaViewport, type ViewportState } from './viewport'

export { FigmaNodeProxy } from './proxy'
export type {
  AgentAnswer,
  AgentAnswerImage,
  AgentQuestion,
  AgentQuestionImage,
  PlannedSection
} from './agent'
export { UNSUPPORTED_PLUGIN_API, type UnsupportedPluginAPIMember } from './unsupported'
export { flushPendingLayout } from './pending-layout'
export type { FigmaEffect } from './effects'
export type { ExportImageOptions } from './types'
// Every Figma node type over Kalka's proxy, as `figma.create*` returns them.
export type * from './node-types'
export type { FigmaFont, FigmaFontName } from './fonts'
export type {
  FigmaVariable,
  FigmaVariableAlias,
  FigmaVariableCollection,
  FigmaVariablesAPI,
  FigmaVariableValue
} from './variables'

export { computeImageHash }

/** A page also holds the selection, which Figma keeps by page and Kalka once for the document. */
type FigmaPage = FigmaNodeProxy & { selection: FigmaNodeProxy[] }

const isPage = (node: FigmaNodeProxy): node is FigmaPage => 'selection' in node

/**
 * The `figma` object scripts and tools edit a document through: the part of Figma's Plugin API
 * Kalka has, plus what its own tools need. `UNSUPPORTED_PLUGIN_API` lists the rest.
 */
export class FigmaAPI implements NodeProxyHost {
  readonly mixed: typeof MIXED = MIXED
  readonly variables: FigmaVariablesAPI = new FigmaVariablesAPI(this)
  /** The interface theme new sections take their fill from, as in Figma. */
  theme: InterfaceTheme = 'light'

  private readonly _styles = new FigmaStylesAPI(this)
  /** One node per layer, so that scripts can compare nodes. */
  private readonly _nodes = new Map<string, FigmaNodeProxy>()
  private _selection: FigmaNodeProxy[] = []
  private _pageId: string
  private _view: ViewportState = { x: 0, y: 0, zoom: 1 }
  private _renderer: SkiaRenderer | null = null

  /** How large the canvas is, which a view is fitted to. Hosts with a canvas replace this. */
  viewSize: () => Size = defaultViewSize
  /** Told of the view and the selection a script or tool sets, for the host to show them. */
  onViewChange: ((view: ViewportState) => void) | null = null
  onSelectionChange: ((ids: string[]) => void) | null = null

  constructor(readonly graph: SceneGraph) {
    startPendingLayout(graph)
    this._pageId = graph.getPages().at(0)?.id ?? graph.rootId
  }

  /** With a renderer, booleans and flattened layers take the outline that is drawn. */
  setRenderer = (renderer: SkiaRenderer | null): void => void (this._renderer = renderer)

  get groupFitOptions(): GroupFitOptions {
    return groupFitOptions(this._renderer, this.graph)
  }

  // --- Finding layers ---

  wrapNode(id: string): FigmaNodeProxy {
    const known = this._nodes.get(id)
    if (known) return known
    const node = new FigmaNodeProxy(id, this.graph, this)
    this._nodes.set(id, node)
    return node
  }

  getNodeById(id: string): FigmaNodeProxy | null {
    return this.graph.hasNode(id) ? this.wrapNode(id) : null
  }

  /** The async lookup that Figma requires in dynamic-page mode; same result as getNodeById. */
  async getNodeByIdAsync(id: string): Promise<FigmaNodeProxy | null> {
    return this.getNodeById(id)
  }

  private _requireNodes(ids: readonly string[]): FigmaNodeProxy[] {
    return ids.map((id) => {
      const node = this.getNodeById(id)
      if (node) return node
      throw new Error(`Node ${id} not found`)
    })
  }

  /** What holds a layer, or the current page for a layer that is gone. */
  private _holderOf(id: string): FigmaNodeProxy {
    return this.wrapNode(this.graph.getNode(id)?.parentId ?? this._pageId)
  }

  get root(): FigmaNodeProxy {
    return this.wrapNode(this.graph.rootId)
  }

  // --- Pages ---

  get currentPageId(): string {
    return this._pageId
  }

  get currentPage(): FigmaPage {
    const page = this.wrapNode(this._pageId)
    if (isPage(page)) return page
    return Object.defineProperty(page, 'selection', {
      configurable: true,
      enumerable: true,
      get: () => this._selection,
      set: (nodes: FigmaNodeProxy[]) => {
        this._selection = nodes
        this.onSelectionChange?.(nodes.map(({ id }) => id))
      }
    }) as FigmaPage
  }

  set currentPage(page: FigmaNodeProxy) {
    this._pageId = page[LAYER].id
  }

  /** Every page is loaded in Kalka, so switching pages is immediate. */
  async setCurrentPageAsync(page: FigmaNodeProxy): Promise<void> {
    const { id } = page[LAYER]
    if (this.graph.getNode(id)?.type !== 'CANVAS') {
      throw new Error('in setCurrentPageAsync: The node is not a page')
    }
    this._pageId = id
  }

  /** Every page is in memory from the start. */
  loadAllPagesAsync = (): Promise<void> => Promise.resolve()

  createPage(): FigmaNodeProxy {
    const added = this.graph.addPage('Page')
    setDefaultPageBackground(this.graph, added, this.theme)
    return this.wrapNode(added.id)
  }

  // --- New layers, as the editor's tools make them, which is how Figma's plugin API makes them ---

  private _create(type: NodeType): FigmaNodeProxy {
    return this.wrapNode(createPluginLayer(this.graph, type, this._pageId, this.theme))
  }

  createComponent = () => this._create('COMPONENT') as FigmaComponentNode
  createEllipse = () => this._create('ELLIPSE') as FigmaEllipseNode
  createFrame = () => this._create('FRAME') as FigmaFrameNode
  createLine = () => this._create('LINE') as FigmaLineNode
  createPolygon = () => this._create('POLYGON') as FigmaPolygonNode
  createRectangle = () => this._create('RECTANGLE') as FigmaRectangleNode
  createSection = () => this._create('SECTION') as FigmaSectionNode
  createStar = () => this._create('STAR') as FigmaStarNode
  createText = () => this._create('TEXT') as FigmaTextNode
  createVector = () => this._create('VECTOR') as FigmaVectorNode

  /** The layers Figma makes from SVG markup, on the current page at its origin. */
  // eslint-disable-next-line kalka/no-mixed-case-acronym-identifiers -- Figma Plugin API name.
  createNodeFromSvg(svg: string): FigmaFrameNode {
    const node = SVGDrawing.read(svg)?.addTo(this.graph, {
      parentId: this._pageId,
      keepEmpty: true
    })
    if (!node) throw new Error('in createNodeFromSvg: Failed to convert SVG file')
    return this.wrapNode(node.id) as FigmaFrameNode
  }

  createImage(data: Uint8Array): { hash: string } {
    const image = { hash: computeImageHash(data) }
    this.graph.images.set(image.hash, data)
    return image
  }

  // --- Layers made of other layers ---

  private _readyToWrap(layers: readonly FigmaLayer[], into: string, by: string): void {
    prepareSlotWrap(this.graph, { layers: layers.map(nodeIdOf), into, by })
  }

  group(nodes: readonly FigmaLayer[], parent: FigmaParent, index?: number): FigmaGroupNode {
    const parentId = nodeIdOf(parent)
    this._readyToWrap(nodes, parentId, 'group')
    const members = nodes.map((node) => rawNodeOf(this.graph, node))
    const { id } = wrapNodes(this.graph, 'GROUP', members, { parentId, index })
    return this.wrapNode(id) as FigmaGroupNode
  }

  ungroup(group: FigmaNodeProxy): FigmaNodeProxy[]
  ungroup(group: SceneNode & ChildrenMixin): SceneNode[]
  ungroup(group: FigmaParent): FigmaNodeProxy[] | SceneNode[] {
    const { id, parentId, childIds } = rawNodeOf(this.graph, group)
    // A text or a shape holds nothing to release, and was only deleted.
    if (!this.graph.isContainer(id)) throw new Error('in ungroup: Expected a layer with children')
    prepareSlotWrap(this.graph, { layers: childIds, into: parentId ?? id, by: 'ungroup' })
    const released = ungroupNode(this.graph, id) ?? []
    return released.map((id) => this.wrapNode(id))
  }

  private _combiner(operation: BooleanOperationType) {
    return (
      nodes: readonly FigmaLayer[],
      parent: FigmaParent,
      index?: number
    ): FigmaBooleanOperationNode => {
      const { graph, groupFitOptions: fit } = this
      this._readyToWrap(nodes, nodeIdOf(parent), operation.toLowerCase())
      const id = booleanOperationOf(graph, operation, nodes, nodeIdOf(parent), index, fit)
      return this.wrapNode(id) as FigmaBooleanOperationNode
    }
  }

  union = this._combiner('UNION')
  subtract = this._combiner('SUBTRACT')
  intersect = this._combiner('INTERSECT')
  exclude = this._combiner('EXCLUDE')

  /** Combines layers given by ID, where the first of them is. */
  booleanOperation(operation: BooleanOperationType, ids: string[]): FigmaBooleanOperationNode {
    return this._combiner(operation)(this._requireNodes(ids), this._holderOf(ids[0]))
  }

  flatten(
    nodes: readonly FigmaLayer[],
    parent: FigmaParent = this.currentPage,
    index?: number
  ): FigmaVectorNode {
    this._readyToWrap(nodes, nodeIdOf(parent), 'flatten')
    const id = flattenOf(this.graph, this._renderer, nodes, nodeIdOf(parent), index)
    return this.wrapNode(id) as FigmaVectorNode
  }

  /** Flattens layers given by ID, where the first of them is. */
  flattenNode(ids: string[]): FigmaVectorNode {
    return this.flatten(this._requireNodes(ids), this._holderOf(ids[0]))
  }

  // --- Components ---

  createComponentFromNode(node: FigmaNodeProxy): FigmaNodeProxy {
    const layer = this.graph.getNode(node[LAYER].id)
    if (!layer) throw new Error('Node not found')
    const parentId = layer.parentId ?? this._pageId
    this._readyToWrap([node], parentId, 'createComponentFromNode')
    const component = componentFromNode(this.graph, layer, parentId)
    return this.wrapNode(component.id)
  }

  combineAsVariants(
    components: ReadonlyArray<ComponentNode | FigmaComponentNode>,
    parent: FigmaParent,
    index?: number
  ): FigmaComponentSetNode {
    const ids = components.map(nodeIdOf)
    const set = combineComponentsAsVariants(this.graph, ids, nodeIdOf(parent), index)
    return this.wrapNode(set.id) as FigmaComponentSetNode
  }

  exposeInstanceSwap(
    slots: readonly FigmaNodeProxy[],
    candidates: readonly FigmaNodeProxy[],
    propertyName = 'Instance'
  ): FigmaNodeProxy {
    const [slotIds, candidateIds] = [slots, candidates].map((nodes) => nodes.map(nodeIdOf))
    const owner = exposeInstanceSwap(this.graph, slotIds, candidateIds, propertyName)
    return this.wrapNode(owner.id)
  }

  // --- Local styles, as Figma's PaintStyle, TextStyle, EffectStyle and GridStyle ---

  createPaintStyle = () => this._styles.create('PAINT')
  createTextStyle = () => this._styles.create('TEXT')
  createEffectStyle = () => this._styles.create('EFFECT')
  createGridStyle = () => this._styles.create('GRID')
  getLocalPaintStyles = () => this._styles.local('PAINT')
  getLocalTextStyles = () => this._styles.local('TEXT')
  getLocalEffectStyles = () => this._styles.local('EFFECT')
  getLocalGridStyles = () => this._styles.local('GRID')
  getLocalPaintStylesAsync = async () => this._styles.local('PAINT')
  getLocalTextStylesAsync = async () => this._styles.local('TEXT')
  getLocalEffectStylesAsync = async () => this._styles.local('EFFECT')
  getLocalGridStylesAsync = async () => this._styles.local('GRID')
  getStyleById = (id: string) => this._styles.byId(id)
  getStyleByIdAsync = async (id: string) => this._styles.byId(id)
  moveLocalPaintStyleAfter = (target: unknown, reference: unknown) =>
    this._styles.moveAfter('PAINT', target, reference)
  moveLocalTextStyleAfter = (target: unknown, reference: unknown) =>
    this._styles.moveAfter('TEXT', target, reference)
  moveLocalEffectStyleAfter = (target: unknown, reference: unknown) =>
    this._styles.moveAfter('EFFECT', target, reference)
  moveLocalGridStyleAfter = (target: unknown, reference: unknown) =>
    this._styles.moveAfter('GRID', target, reference)
  moveLocalPaintFolderAfter = (target: string, reference: string | null) =>
    this._styles.moveFolderAfter('PAINT', target, reference)
  moveLocalTextFolderAfter = (target: string, reference: string | null) =>
    this._styles.moveFolderAfter('TEXT', target, reference)
  moveLocalEffectFolderAfter = (target: string, reference: string | null) =>
    this._styles.moveFolderAfter('EFFECT', target, reference)
  moveLocalGridFolderAfter = (target: string, reference: string | null) =>
    this._styles.moveFolderAfter('GRID', target, reference)

  // --- The document's variables as they are stored, for tools; scripts have `figma.variables` ---

  getVariableById = (id: string): Variable | null => this.graph.variables.get(id) ?? null

  getLocalVariables(type?: string): Variable[] {
    const all = Array.from(this.graph.variables.values())
    return type ? all.filter((variable) => variable.type === type) : all
  }

  createVariable = (...given: Parameters<SceneGraph['createVariable']>): Variable =>
    this.graph.createVariable(...given)

  deleteVariable = (id: string): void => this.graph.removeVariable(id)

  /** Sets a variable's value in one mode, and lays out again the layers that follow it. */
  setVariableValue(id: string, modeId: string, value: VariableValue): void {
    const values = this.graph.variables.get(id)?.valuesByMode
    if (!values) throw new Error(`Variable "${id}" not found`)
    values[modeId] = structuredClone(value)
    reconcileVariableLayouts(this.graph, { variables: [id] })
  }

  getVariableCollectionById = (id: string): VariableCollection | null =>
    this.graph.variableCollections.get(id) ?? null

  getLocalVariableCollections = (): VariableCollection[] =>
    Array.from(this.graph.variableCollections.values())

  createVariableCollection = (name: string): VariableCollection => this.graph.createCollection(name)

  deleteVariableCollection = (id: string): void => this.graph.removeCollection(id)

  bindVariable = (nodeId: string, ...binding: [field: string, variableId: string]): void =>
    this._rebind(nodeId, () => this.graph.bindVariable(nodeId, ...binding))

  unbindVariable = (nodeId: string, field: string): void =>
    this._rebind(nodeId, () => this.graph.unbindVariable(nodeId, field))

  /** Changes a layer's bindings and lays out what then measures differently. */
  private _rebind(nodeId: string, change: () => void): void {
    change()
    reconcileVariableLayouts(this.graph, { subtrees: [nodeId] })
  }

  // --- Viewport ---

  get viewport(): FigmaViewport {
    return figmaViewport(this._view, this.viewSize, this._lookAt)
  }

  set viewport({ center, zoom }: Pick<FigmaViewport, 'center' | 'zoom'>) {
    this._lookAt({ x: center.x, y: center.y, zoom })
  }

  private readonly _lookAt = (view: ViewportState): void => {
    this._view = view
    this.onViewChange?.(view)
  }

  // --- Fonts and brushes ---

  /**
   * Loads the font so text measures and draws with it from then on. Hosts with their own font
   * sources replace this; a font that cannot load is skipped, where Figma would reject.
   */
  async loadFontAsync({ family, style }: FigmaFontName): Promise<void> {
    await loadDocumentFont(this.graph, family, style).catch(() => null)
  }

  /** None unless the host, which knows the fonts of its machine, replaces this. */
  listAvailableFontsAsync(): Promise<FigmaFont[]> {
    return Promise.resolve([])
  }

  getFontStatus(): DocumentFontStatus {
    return documentFontStatus(this.graph, this._pageId)
  }

  /** Kalka's brushes are built in, so they are always loaded. */
  loadBrushesAsync(_brushType: 'STRETCH' | 'SCATTER'): Promise<void> {
    return Promise.resolve()
  }

  // --- What Figma gives plugins next to the document ---

  base64Encode(data: Uint8Array): string {
    return fromUint8Array(data)
  }

  base64Decode(data: string): Uint8Array {
    if (isValid(data)) return toUint8Array(data)
    throw new TypeError('Invalid Base64 string')
  }

  /** Scripts run without a window to notify in, so the message goes to the log. */
  notify(message: string): { cancel: () => void } {
    console.warn(`[figma.notify] ${message}`)
    return { cancel: () => undefined }
  }

  /** A tool call undoes as one step, so there are no steps to mark or go back to within it. */
  commitUndo = (): void => undefined
  triggerUndo = (): void => undefined

  // --- What the host adds ---

  exportImage?: (nodeIds: string[], options: ExportImageOptions) => Promise<Uint8Array | null>
  rasterCodec?: RasterCodec
  /** The document as the current AI run found it, or null if the run left `pageId` alone. */
  changeBaseline?: (pageId: string) => SceneGraph | null
  /** Where icon tools look icons up: Iconify's service, or a set the host serves or bundles. */
  icons: IconProvider = iconify
  /**
   * Lets go of layers the calling agent marked as being built, those named or all of them with
   * null, and returns those it let go of. Absent in hosts that show no such marks.
   */
  finishWorking?: (nodeIds: string[] | null) => string[]
  /**
   * Shows what the calling agent is doing now next to its name on the canvas, or clears it with
   * an empty text. Absent in hosts that show no agents.
   */
  setAgentStatus?: (text: string) => void
  /**
   * Shows the sections the calling agent is about to build as empty outlines on the canvas, in
   * order, or clears them with an empty list. Absent in hosts that show no agents.
   */
  setAgentPlan?: (sections: PlannedSection[]) => void
  /**
   * Shows the calling agent's questions to the person, one at a time with suggested answers, and
   * resolves with what they answered, or null when they skipped. Absent in hosts with no person
   * to ask.
   */
  askUser?: (questions: AgentQuestion[]) => Promise<AgentAnswer[] | null>
  /** The name the calling agent's comment replies carry, when the host knows it. */
  commentAuthorName?: string
}
