import {
  BLACK,
  DEFAULT_FONT_FAMILY,
  DEFAULT_STROKE_MITER_LIMIT,
  DEFAULT_STROKE_WEIGHT
} from './constants'
import { createInstanceOverrideState } from './instance-overrides'
import type { NodeType, SceneNode, SourceMetadata } from './types'

/** What a layer keeps of the file it was read from: nothing, for a layer made here. */
export function createDefaultSourceMetadata(): SourceMetadata {
  return {
    format: null,
    id: null,
    orderKey: null,
    editedFields: [],
    fig: {
      layout: null,
      rawNodeFields: {},
      rawSize: null,
      rawTransform: null,
      uniformScaleFactor: null,
      componentPropAssignments: [],
      symbolOverrides: [],
      derivedSymbolData: [],
      derivedSymbolDataLayoutVersion: null
    }
  }
}

/** Strokes go inside a shape, around a text, and along the middle of a line, as in Figma. */
export function defaultStrokeAlign(type: NodeType): SceneNode['strokeAlign'] {
  if (type === 'TEXT') return 'OUTSIDE'
  return type === 'LINE' || type === 'VECTOR' ? 'CENTER' : 'INSIDE'
}

/**
 * The weight and side of a stroke added to a layer, from the panel or by a plugin: those of its
 * first stroke, or the layer's own when it has none.
 */
export function newStrokeGeometry(
  layer: Pick<SceneNode, 'strokes' | 'strokeWeight' | 'strokeAlign'>
): Pick<SceneNode['strokes'][number], 'weight' | 'align'> {
  const { weight, align } = layer.strokes.at(0) ?? {
    weight: layer.strokeWeight,
    align: layer.strokeAlign
  }
  return { weight, align }
}

/**
 * A new layer with every field a layer can have, so that all of them share one shape whatever is
 * set later: JavaScriptCore turns an object that gains a key into a dictionary, which is slower
 * and larger. The fields are written out in one literal for V8, which takes fifty times longer to
 * spread shared defaults into an object this large.
 */
export function createDefaultNode(
  generateId: () => string,
  type: NodeType,
  overrides: Partial<SceneNode> = {}
): SceneNode {
  return {
    id: generateId(),
    type,
    name: type[0] + type.slice(1).toLowerCase(),
    source: createDefaultSourceMetadata(),
    instanceOverrides: createInstanceOverrideState(),
    fills: type === 'TEXT' ? [{ type: 'SOLID', color: BLACK, opacity: 1, visible: true }] : [],
    strokeAlign: defaultStrokeAlign(type),
    // Place, size and shape
    parentId: null,
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    rotation: 0,
    flipX: false,
    flipY: false,
    derivedLayout: null,
    minWidth: null,
    maxWidth: null,
    minHeight: null,
    maxHeight: null,
    horizontalConstraint: 'MIN',
    verticalConstraint: 'MIN',
    cornerRadius: 0,
    topLeftRadius: 0,
    topRightRadius: 0,
    bottomLeftRadius: 0,
    bottomRightRadius: 0,
    independentCorners: false,
    cornerSmoothing: 0,
    pointCount: 5,
    starInnerRadius: 0.38,
    arcData: null,
    vectorNetwork: null,
    handleMirroring: 'NONE',
    booleanOperation: undefined,
    childIds: [],
    fillGeometry: [],
    strokeGeometry: [],
    // What it shows
    visible: true,
    opacity: 1,
    blendMode: 'PASS_THROUGH',
    clipsContent: false,
    isMask: false,
    maskType: 'ALPHA',
    maskIsOutline: false,
    shader: null,
    videoPlayback: null,
    strokeWeight: DEFAULT_STROKE_WEIGHT,
    strokeCap: 'NONE',
    strokeJoin: 'MITER',
    strokeMiterLimit: DEFAULT_STROKE_MITER_LIMIT,
    strokeBrush: null,
    independentStrokeWeights: false,
    borderTopWeight: 0,
    borderRightWeight: 0,
    borderBottomWeight: 0,
    borderLeftWeight: 0,
    strokes: [],
    strokeWidthProfile: [],
    dashPattern: [],
    effects: [],
    guides: [],
    layoutGrids: [],
    // Text
    text: '',
    fontFamily: DEFAULT_FONT_FAMILY,
    fontSize: 14,
    fontWeight: 400,
    italic: false,
    lineHeight: null,
    lineHeightUnit: 'PIXELS',
    letterSpacing: 0,
    letterSpacingUnit: 'PIXELS',
    paragraphSpacing: 0,
    paragraphIndent: 0,
    listSpacing: 0,
    leadingTrim: 'NONE',
    maxLines: null,
    textAlignHorizontal: 'LEFT',
    textAlignVertical: 'TOP',
    textAutoResize: 'NONE',
    textCase: 'ORIGINAL',
    textDirection: 'AUTO',
    textLanguage: null,
    textTruncation: 'DISABLED',
    textDecoration: 'NONE',
    textDecorationStyle: 'SOLID',
    textDecorationThickness: null,
    textDecorationSkipInk: true,
    textUnderlineOffset: null,
    textPicture: null,
    textPathData: null,
    textPathBox: null,
    derivedTextGlyphs: null,
    styleRuns: [],
    listLines: [],
    fontVariations: [],
    fontFeatures: [],
    textDecorationFills: [],
    // Layout, of its children and in its parent
    layoutMode: 'NONE',
    layoutDirection: 'AUTO',
    layoutWrap: 'NO_WRAP',
    primaryAxisSizing: 'FIXED',
    primaryAxisAlign: 'MIN',
    counterAxisSizing: 'FIXED',
    counterAxisAlign: 'MIN',
    counterAxisAlignContent: 'AUTO',
    itemSpacing: 0,
    counterAxisSpacing: 0,
    paddingLeft: 0,
    paddingTop: 0,
    paddingRight: 0,
    paddingBottom: 0,
    itemReverseZIndex: false,
    strokesIncludedInLayout: false,
    gridColumnGap: 0,
    gridRowGap: 0,
    layoutPositioning: 'AUTO',
    layoutGrow: 0,
    layoutAlignSelf: 'AUTO',
    gridPosition: null,
    gridChildHorizontalAlign: 'AUTO',
    gridTemplateColumns: [],
    gridTemplateRows: [],
    // Links to styles, components and libraries
    sharedStyleType: null,
    fillStyleId: null,
    strokeStyleId: null,
    effectStyleId: null,
    textStyleId: null,
    gridStyleId: null,
    componentId: null,
    componentScale: 1,
    componentKey: null,
    librarySource: null,
    sourceLibraryKey: null,
    publishId: null,
    publishedVersion: null,
    sharedSymbolVersion: null,
    overrideKey: null,
    isPublishable: false,
    isSymbolPublishable: false,
    isExposedInstance: false,
    symbolDescription: '',
    responsiveSource: null,
    componentPropertyDefinitions: [],
    componentPropertyReferences: [],
    componentPropertyAssignments: {},
    componentPropertyValues: {},
    variantPropSpecs: [],
    symbolLinks: [],
    boundVariables: {},
    variableModes: {},
    variableBindingScales: {},
    variableAssignmentScales: {},
    // HTML and CSS
    htmlTag: null,
    written: null,
    writtenElement: null,
    slant: null,
    htmlClasses: [],
    keptHTML: [],
    cssClasses: [],
    style: {},
    // Prototype
    overflowDirection: 'NONE',
    scrollBehavior: 'SCROLLS',
    overlayPositionType: 'CENTER',
    overlayBackground: null,
    overlayBackgroundInteraction: 'NONE',
    prototypeStartingPoint: null,
    prototypeDevice: null,
    prototypeBackground: null,
    reactions: [],
    // In the editor
    locked: false,
    expanded: true,
    autoRename: true,
    internalOnly: false,
    projectMemory: null,
    comments: [],
    frameReviews: [],
    annotationCategories: [],
    devResources: [],
    exportSettings: [],
    pluginData: [],
    pluginRelaunchData: [],
    ...overrides
  } satisfies SceneNode & Record<keyof SceneNode, unknown>
}

/** Containers that fit their children and set no coordinates of their own, as in Figma. */
export const FITTED_CONTAINER_TYPES: ReadonlySet<NodeType> = new Set<NodeType>([
  'BOOLEAN_OPERATION',
  'GROUP'
])

export const CONTAINER_TYPES = new Set<NodeType>([
  ...FITTED_CONTAINER_TYPES,
  'CANVAS',
  'SECTION',
  'FRAME',
  'COMPONENT_SET',
  'COMPONENT',
  'INSTANCE'
])
