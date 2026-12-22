import type { CanvasKit } from 'canvaskit-wasm'

import type { DocumentColorSpace, SceneGraph, SceneGraphEvents } from '@kalka/scene-graph'
import type { CanvasGuide } from '@kalka/scene-graph/guides'
import type { UndoManager } from '@kalka/scene-graph/undo'

import type { SkiaRenderer } from '#core/canvas/renderer'
import type { RotationPreview, ViewportTransform } from '#core/geometry'
import type { IconProvider } from '#core/icons/provider'
import type { TextEditor } from '#core/text/editor'
import type { FontResolutionEvent, FontResolutionSnapshot } from '#core/text/resolver'

import type { EditorState, NavigationPhase, NavigationState } from './state/types'
import type { ExternalTextEditor } from './text/external'

export type {
  EditorSharedState,
  EditorState,
  EditorViewState,
  ShapeBuilderOverlay,
  WidthEditOverlay,
  WidthHandle
} from './state/types'
export type { ExternalTextEditor, TextCaretControl } from './text/external'

export type Tool =
  | 'SELECT'
  | 'FRAME'
  | 'SECTION'
  | 'RECTANGLE'
  | 'ELLIPSE'
  | 'LINE'
  | 'ARROW'
  | 'POLYGON'
  | 'STAR'
  | 'TEXT'
  | 'PEN'
  | 'PENCIL'
  | 'SCALE'
  | 'SHAPE_BUILDER'
  | 'VARIABLE_WIDTH'
  | 'HAND'

/** Images a pasted Figma layer refers to, and how many could not be found. */
export interface ClipboardImageResolution {
  total: number
  missing: number
  fetchAttempted: boolean
}

export type FigmaClipboardImageResolver = (
  fileKey: string,
  hashes: string[]
) => Promise<ReadonlyMap<string, Uint8Array>>

/** What the app around an editor does for it. */
interface EditorHost {
  loadFont: (
    family: string,
    style: string,
    characters?: string,
    signal?: AbortSignal
  ) => Promise<ArrayBuffer | null>
  getViewportSize: () => { width: number; height: number }
  /** Where icons are searched and fetched; Iconify unless given. */
  icons: IconProvider
}

export interface EditorOptions extends Partial<EditorHost> {
  graph?: SceneGraph
  state?: EditorState
  resolveFigmaClipboardImages?: FigmaClipboardImageResolver
  skipInitialGraphSetup?: boolean
}

type DrawnVersions = Pick<EditorState, 'renderVersion' | 'sceneVersion'>

/** A handler told what something is now, and what it was. */
type Changed<Value> = (current: Value, previous: Value) => void

export interface EditorEvents extends SceneGraphEvents {
  'graph:replaced': (graph: SceneGraph) => void
  'document:color-space-changed': (colorSpace: DocumentColorSpace) => void
  'history:changed': () => void

  'page:changed': Changed<string>
  'selection:changed': Changed<string[]>
  'tool:changed': Changed<Tool>
  'viewport:changed': Changed<ViewportTransform>
  'navigation:changed': Changed<NavigationState>
  'guides:changed': (ownerId: string, guides: readonly CanvasGuide[]) => void
  'rotation:preview-changed': (preview: RotationPreview | null) => void

  /** The document or what is drawn over it changed. */
  'render:requested': (versions: DrawnVersions) => void
  /** Only the picture is to be drawn again. */
  'repaint:requested': (versions: DrawnVersions) => void

  'clipboard:images-missing': (resolution: ClipboardImageResolution) => void
  'font:resolution-changed': (event: FontResolutionEvent, snapshot: FontResolutionSnapshot) => void
  /** Figma's Collapse layers (Option+L): the layers panel folds every layer. */
  'layers:collapse-requested': () => void
}

export type EditorEventName = keyof EditorEvents

/** What the editor's commands work with. */
export interface EditorContext extends EditorHost {
  /** Read it each time: opening another document replaces it. */
  graph: SceneGraph
  state: EditorState
  undo: UndoManager
  resolveFigmaClipboardImages: FigmaClipboardImageResolver | null

  getCk: () => CanvasKit | null
  getRenderer: () => SkiaRenderer | null
  getTextEditor: () => TextEditor | null
  getExternalTextEditor: () => ExternalTextEditor | null

  requestRender: () => void
  /** A document change the canvas does not draw: views and saving follow, nothing is redrawn. */
  requestRefresh: () => void
  requestRepaint: () => void
  /** Returns what ends the edit. */
  beginInteractiveEdit: () => () => void

  setSelectedIds: (ids: Set<string>) => void
  setActiveTool: (tool: Tool) => void
  setNavigationPhase: (phase: NavigationPhase, inputAt?: number) => void

  runLayoutForNode: (id: string) => void
  /** Runs an operation, then lays out what it changed, or `fallbackId` when that calls for no layout. */
  runMutationWithLayout: <Result>(
    operation: () => Result | Promise<Result>,
    fallbackId?: string,
    beforeLayout?: (result: Result) => Promise<void> | void
  ) => Promise<Result>

  onEditorEvent: <Name extends EditorEventName>(
    event: Name,
    handler: EditorEvents[Name]
  ) => () => void
  emitEditorEvent: <Name extends EditorEventName>(
    event: Name,
    ...args: Parameters<EditorEvents[Name]>
  ) => void
  subscribeToGraph: () => void
}
