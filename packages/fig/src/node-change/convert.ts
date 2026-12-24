import { omitBy } from 'es-toolkit'

import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { KALKA_PLUGIN_DATA, type LayoutGrid, type SceneNode } from '@kalka/scene-graph'

import { importCanvasGuides } from './canvas-guides'
import { importDevResources } from './handoff'
import { componentFields, definesVariants } from './layer/component'
import { layoutFields } from './layer/layout'
import { styleFields, variableModes } from './layer/links'
import { outlineFields } from './layer/outline'
import { cornerFields, placementFields, sizeLimitFields } from './layer/placement'
import { occurrenceSource, recordSource } from './layer/source'
import { textFields } from './layer/text'
import { booleanOperation, type RecordType, recordType } from './layer/values'
import { convertEffects, convertFills } from './paint'
import { savedTextPath, setTextOnPath } from './path/text-layout'
import {
  extractBoundVariables,
  extractExportSettings,
  extractHTMLElement,
  extractLibrarySource,
  extractPluginData,
  extractPluginRelaunchData,
  extractStyle,
  extractTextPathBox,
  readNodeChangePluginData
} from './plugin-data'
import { importPrototypeFields } from './prototype'
import { numericVariableAssignmentScales, sourceVariableBindingScales } from './variable/bindings'
import { importVideoPlayback } from './video'

/** A record's layer fields, new for each call, so the caller may add to them. */
export interface ConvertedRecord {
  nodeType: RecordType
  props: Partial<SceneNode>
}

/** Whether a layer keeps its whole record, or, inside an instance, only what its layout set. */
type KeptSource = 'source' | 'occurrence'

/**
 * Whether the layer would take a number no layer can have. Some writers save NaN stroke weights,
 * and a single size or position of that kind breaks the bounds of a whole page. The one NaN with
 * a meaning is wrapped lines spaced as their children are.
 */
function isBrokenNumber(value: unknown, field: string): boolean {
  if (typeof value !== 'number' || Number.isFinite(value)) return false
  return !(field === 'stackCounterSpacing' && Number.isNaN(value))
}

/**
 * The record without its broken numbers, so the layer takes the fields' defaults. Nested values
 * stay: Figma saves an infinite size for an axis without a maximum.
 */
function withFiniteNumbers(record: NodeChange): NodeChange {
  for (const field of Object.keys(record))
    if (isBrokenNumber(record[field], field)) return omitBy(record, isBrokenNumber)
  return record
}

/**
 * The type of the layer a record makes. Figma saves component sets and groups as frames: a set is
 * the one that defines variants, and a group the one that fits its children without auto layout,
 * where a frame that hugs them has a `stackMode`.
 */
function layerType(nc: NodeChange): RecordType {
  const type = recordType(nc.type)
  if (readNodeChangePluginData(nc, KALKA_PLUGIN_DATA.nodeType) === 'COMPONENT_SET')
    return 'COMPONENT_SET'
  if (type !== 'FRAME') return type
  if (definesVariants(nc)) return 'COMPONENT_SET'
  return nc.resizeToFit === true && (nc.stackMode ?? 'NONE') === 'NONE' ? 'GROUP' : type
}

/** How a layer is painted, and what it hides. Figma's name for a vector mask is OUTLINE. */
function appearanceFields(nc: NodeChange) {
  const maskType = nc.maskType === 'OUTLINE' ? 'VECTOR' : (nc.maskType ?? 'ALPHA')
  return {
    visible: nc.visible ?? true,
    opacity: nc.opacity ?? 1,
    blendMode: (nc.blendMode ?? 'PASS_THROUGH') as SceneNode['blendMode'],
    fills: convertFills(nc.fillPaints),
    effects: convertEffects(nc.effects),
    shader: readNodeChangePluginData(nc, KALKA_PLUGIN_DATA.shader) ?? null,
    isMask: nc.mask ?? false,
    maskIsOutline: nc.maskIsOutline ?? false,
    maskType: maskType as SceneNode['maskType'],
    clipsContent: nc.frameMaskDisabled === false && nc.resizeToFit !== true
  } satisfies Partial<SceneNode>
}

function variableFields(nc: NodeChange) {
  return {
    boundVariables: extractBoundVariables(nc),
    variableBindingScales: sourceVariableBindingScales(nc),
    variableAssignmentScales: numericVariableAssignmentScales(),
    variableModes: variableModes(nc)
  } satisfies Partial<SceneNode>
}

/** What plugins, exports and libraries know of a layer. */
function attachedFields(nc: NodeChange) {
  return {
    pluginData: extractPluginData(nc),
    pluginRelaunchData: extractPluginRelaunchData(nc),
    exportSettings: extractExportSettings(nc),
    librarySource: extractLibrarySource(nc)
  } satisfies Partial<SceneNode>
}

export function convertNodeChange(
  record: NodeChange,
  blobs: Uint8Array[],
  keeps: KeptSource = 'source'
): ConvertedRecord {
  const nc = withFiniteNumbers(record)
  const nodeType = layerType(nc)
  const styles = styleFields(nc)
  const props: Partial<SceneNode> = {
    name: nc.name ?? nodeType,
    source: keeps === 'source' ? recordSource(nc, blobs) : occurrenceSource(nc),
    locked: nc.locked ?? false,
    expanded: true,
    autoRename: nc.autoRename !== false,
    // The layers that hold shared styles are never shown.
    internalOnly: nc.internalOnly === true || styles.sharedStyleType !== null,
    booleanOperation:
      nc.type === 'BOOLEAN_OPERATION' ? booleanOperation(nc.booleanOperation) : undefined,
    layoutGrids: structuredClone(nc.layoutGrids ?? []) as LayoutGrid[],
    guides: importCanvasGuides(nc.guides),
    ...placementFields(nc),
    ...sizeLimitFields(nc),
    ...cornerFields(nc),
    ...appearanceFields(nc),
    ...outlineFields(nc, blobs),
    ...styles,
    ...variableFields(nc),
    ...textFields(nc, blobs),
    ...layoutFields(nc),
    ...componentFields(nc, nodeType),
    ...attachedFields(nc),
    ...extractHTMLElement(nc),
    ...extractStyle(nc),
    ...importPrototypeFields(nc),
    ...importVideoPlayback(nc),
    ...importDevResources(nc)
  }
  const path = savedTextPath(nc, blobs)
  if (path) setTextOnPath(props, path, extractTextPathBox(nc))
  return { nodeType, props }
}

/** The fields of a record with its type among them; `convertNodeChange` keeps the two apart. */
export function nodeChangeToProps(
  record: NodeChange,
  blobs: Uint8Array[],
  keeps?: KeptSource
): Partial<SceneNode> & Pick<ConvertedRecord, 'nodeType'> {
  const { nodeType, props } = convertNodeChange(record, blobs, keeps)
  return Object.assign(props, { nodeType })
}
