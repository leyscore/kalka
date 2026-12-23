export {
  ANTI_SLOP_GUIDE,
  CODEGEN_PROMPT,
  DESIGN_BRIEF,
  DESIGN_GUIDE,
  STYLE_NAMES,
  STYLE_SYSTEM,
  styleGuide,
  type StyleName
} from './prompts'

export { getComponentCatalog, registerComponentCatalog } from './component-catalog'
// Kalka Fresh is built with the Figma API, so it ships with the tools rather than `library`.
export { buildFreshLibraryGraph, freshLibraryRevision } from '#core/library/fresh/build'
export {
  insertFreshComponent,
  type InsertedFresh,
  type InsertFreshInput
} from '#core/library/fresh/insert'
export type {
  ComponentCatalog,
  ComponentCatalogInsertInput,
  ComponentCatalogLibraryAsset
} from './component-catalog'
export { ALL_TOOLS, CORE_TOOLS, EXTENDED_TOOLS } from './registry'
export { editPageCode } from './html/code'
export { dropOwnStyles, moveStylesToClass, pageClassValues } from './html/page-classes'
export { codeLayer, editPageCode, layerCode } from './html/code'
export { readForWidth } from './html/reading'
export {
  importWritten,
  insertWritten,
  readWrittenImport,
  type WrittenImportOptions
} from './html/import'
export { loadRemoteFiles, missingRemoteFiles, setRemoteFileFetch } from './html/remote'
export { exportImage } from './vector'
export * from './schema'
export { NodeNotFoundError, nodeSummary, nodeToResult, requireNode } from './layers'
export { toolNumber } from './input'
export { toolsToAI } from './ai-adapter'
export type { ToolLogEntry, AIAdapterOptions, StepBudget } from './ai-adapter'
export {
  calcClusterConfidence,
  compileScript,
  diffDocuments,
  diffPageLayersJSX,
  FigmaScriptError,
  runFigmaScript,
  wrapEvalCode
} from './analyze'
export type {
  FigmaScriptResult,
  ScriptChanges,
  ScriptConsole,
  ScriptLogEntry,
  ScriptOptions
} from './analyze'
export type {
  DocumentDiff,
  DocumentDiffOptions,
  LayerJSXChange,
  PatchedLayer,
  VisualDiff
} from './analyze'
export {
  VALID_OVERLAP_CATEGORIES,
  VALID_OVERLAP_SCOPES,
  VALID_OVERLAP_SEVERITIES,
  parseOverlapCategories,
  parseOverlapScope,
  parseOverlapSeverity
} from './analyze/overlaps/params'
export { setPexelsAPIKey, setUnsplashAccessKey } from './stock-photo'
export { importSVG } from './create'
export {
  editCSSClass,
  finishesScreen,
  setHTMLElement,
  showFinishedScreen,
  type FinishedScreen
} from './html'
export {
  ASK_USER_MAX_SENT_PICTURES,
  askUser,
  finishWorkingOnNodes,
  planSections,
  readStyle,
  SECTION_HEIGHT_MAX,
  SECTION_NAME_MAX_LENGTH,
  SECTION_PLAN_MAX,
  setStatus,
  styleNamed
} from './presence'
export {
  findReferences,
  REFERENCE_COUNT,
  searchReferences,
  type VisualReference
} from './references'
export { documentSummary, type DocumentSummary } from './document-summary'
export { addReviewNote, claimWaitingComments, finishReview } from './comments'
