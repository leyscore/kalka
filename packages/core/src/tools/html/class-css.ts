import { isEqual } from 'es-toolkit'

import {
  CSS_CLASS_FIELDS,
  classStyleFromNode,
  documentCSSClasses,
  findCSSClass,
  type CSSClass,
  type CSSClassKind,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'
import { fieldsOwning } from '@kalka/scene-graph/css-model'

import { rootRule } from '#core/tools/html/page-css'

/**
 * Classes from CSS as an agent writes it. Declarations go through the same CSS engine as
 * `write_html`, so shorthands (`padding: 0 28px`, `background: #fff`), relative units and the
 * cascade read as a browser reads them; the class keeps the fields of its kind those declarations
 * set and reports the rest, which a class cannot hold.
 */

/** Text properties: a rule of only these styles text; any other makes it style boxes. */
const TEXT_PROPERTY = /^(?:color|font(?:-.*)?|line-height|letter-spacing|text-.*|white-space)$/

/** A line height or letter spacing in units of the font size: a number, `em` or a percentage. */
const RELATIVE_TO_FONT = /^(-?[\d.]+)(em|%)?$/

/** The CSS a class of each kind can hold, as the fields in `CSS_CLASS_FIELDS` write it. */
const CLASS_PROPERTIES: Record<CSSClassKind, RegExp> = {
  box: /^(?:background(?:-color)?|border(?:-.*)?|outline(?:-.*)?|box-shadow|filter|backdrop-filter|opacity|mix-blend-mode|display|flex-direction|flex-wrap|justify-content|align-items|align-content|gap|row-gap|column-gap|padding(?:-.*)?)$/,
  text: /^(?:color|font(?:-family|-weight|-style|-size)?|line-height|letter-spacing|text-align|text-transform|text-decoration(?:-.*)?|text-shadow|opacity|mix-blend-mode)$/
}

const NOT_HELD: Record<CSSClassKind, string> = {
  box: 'a box class holds paint, borders, corners, shadows, padding and auto layout: set sizes and position on the layers, and type on a text class',
  text: 'a text class holds type and color: set the rest on the layers'
}

/** A corner radius written as a percentage. */
const PERCENT_RADIUS = /^border(?:-\w+-\w+)?-radius:.*%/

/** A paint that takes the color of the text around each layer, which a class cannot know. */
const CURRENT_COLOR = /\bcurrentcolor\b/i

const BORDER_PROPERTY = /^border(?!.*radius)/
const BORDER_FIELDS = ['strokes', 'strokeWeight', 'strokeAlign', 'dashPattern'] as const

/** A length relative to the font size in pixels, or null when it is not one. */
function resolvedAgainstFont(property: string, value: string, fontSize: number): string | null {
  const match = RELATIVE_TO_FONT.exec(value.trim())
  if (!match) return null
  const amount = Number.parseFloat(match[1])
  // A bare number is a multiple for line-height; letter-spacing takes no unitless value but 0.
  if (!match[2] && property === 'letter-spacing') return amount === 0 ? '0px' : null
  const scale = match[2] === '%' ? amount / 100 : amount
  return `${Math.round(scale * fontSize * 100) / 100}px`
}

function pixelFontSize(declarations: Record<string, string>): number | null {
  const match = /^([\d.]+)px$/.exec(declarations['font-size']?.trim() ?? '')
  return match ? Number.parseFloat(match[1]) : null
}

/** The kind a class written as `declarations` most likely has: text when it only styles text. */
export function inferredClassKind(declarations: Record<string, string>): CSSClassKind {
  const names = Object.keys(declarations)
  return names.length > 0 && names.every((name) => TEXT_PROPERTY.test(name)) ? 'text' : 'box'
}

export function cssRule(selector: string, declarations: Record<string, string>): string {
  const body = Object.entries(declarations)
    .map(([name, value]) => `${name}: ${value}`)
    .join('; ')
  return `${selector} { ${body} }`
}

function findLayer(graph: SceneGraph, kind: CSSClassKind): SceneNode | undefined {
  for (const page of graph.getPages())
    for (const root of graph.getChildren(page.id))
      for (const node of [root, ...graph.flattenTree(root.id).map((entry) => entry.node)])
        if ((node.type === 'TEXT') === (kind === 'text')) return node
  return undefined
}

interface AuthoredClass {
  declarations: Record<string, string>
  /** What the class held once written: another style since means someone edited it. */
  style: CSSClass['style']
}

/**
 * The CSS each class was last written with in this session, so later HTML that names a class
 * also inherits what its fields cannot hold, such as a button class's font for its label.
 */
const authoredClasses = new WeakMap<SceneGraph, Map<string, AuthoredClass>>()

/** Remembers the CSS a class was just written with, merged over what it had. */
export function rememberClassCSS(
  graph: SceneGraph,
  name: string,
  declarations: Record<string, string>
): void {
  const classes = authoredClasses.get(graph) ?? new Map<string, AuthoredClass>()
  authoredClasses.set(graph, classes)
  classes.set(name, {
    declarations: { ...classes.get(name)?.declarations, ...declarations },
    style: structuredClone(findCSSClass(graph, name)?.style ?? {})
  })
}

export interface ClassFromCSS {
  cssClass: CSSClass
  /** Declarations the class cannot hold, with why, for the agent to set on the layers. */
  ignored: Record<string, string>
}

/** A declaration as a class holds it, or why it cannot. */
type Holding = { value: string } | { reason: string }

/** A percentage radius is of each layer's own box, which a class does not have. */
function heldRadius(value: string): Holding {
  const shares = value.trim().split(/[\s/]+/)
  const round = shares.every((share) => share.endsWith('%') && Number.parseFloat(share) >= 50)
  if (round) return { value: '9999px' }
  return { reason: "a share of each layer's size: set it in px, or on each layer" }
}

/** Layers hold line height and spacing in pixels, so a class resolves them against its own font. */
function heldTextMeasure(property: string, value: string, fontSize: number | null): Holding {
  const authored = value.trim()
  if (!RELATIVE_TO_FONT.test(authored) || /^0(?:px)?$/.test(authored)) return { value }
  const resolved = fontSize === null ? null : resolvedAgainstFont(property, value, fontSize)
  if (resolved !== null) return { value: resolved }
  return {
    reason:
      'relative to the font size, which this class does not set in px: add font-size to the class or set it on each layer'
  }
}

/** What a class of `kind` makes of one declaration, whatever the layers that will use it. */
function held(
  kind: CSSClassKind,
  property: string,
  value: string,
  fontSize: number | null
): Holding {
  if (!CLASS_PROPERTIES[kind].test(property)) return { reason: NOT_HELD[kind] }
  if (CURRENT_COLOR.test(value) && property !== 'color')
    return { reason: "currentColor is each layer's own text color: set it on each layer" }
  if (PERCENT_RADIUS.test(`${property}:${value}`)) return heldRadius(value)
  if (property === 'line-height' || property === 'letter-spacing')
    return heldTextMeasure(property, value, fontSize)
  return { value }
}

/** A class of `kind` holding what `declarations` set, read by the CSS engine. */
export async function cssClassFromDeclarations(
  name: string,
  kind: CSSClassKind,
  declarations: Record<string, string>,
  /** The page's custom properties the declarations may read. */
  variables: Record<string, string> = {}
): Promise<ClassFromCSS> {
  const { htmlToSceneGraph } = await import('@kalka/dom-css')
  const ignored: Record<string, string> = {}
  const kept: Record<string, string> = {}
  const fontSize = pixelFontSize(declarations)
  for (const [property, value] of Object.entries(declarations)) {
    const holding = held(kind, property, value, fontSize)
    if ('reason' in holding) ignored[property] = holding.reason
    else kept[property] = holding.value
  }

  const fields: readonly string[] = CSS_CLASS_FIELDS[kind]
  const owned = [...fieldsOwning(Object.keys(kept))].filter((field) => fields.includes(field))
  // Shorthands own their longhands' fields.
  if ('background' in kept) owned.push('fills')
  if ('font' in kept) owned.push('fontFamily', 'fontSize', 'fontWeight', 'italic', 'lineHeight')

  const markup =
    kind === 'text'
      ? '<p class="kalka-class">Aa</p>'
      : '<div class="kalka-class"><span>Aa</span></div>'
  const imported = await htmlToSceneGraph(
    `<style>${rootRule(variables)}${cssRule('.kalka-class', kept)}</style>${markup}`,
    { pageName: 'Class' }
  )
  const layer = findLayer(imported, kind)
  const read = layer ? classStyleFromNode(layer) : {}
  if (layer?.independentStrokeWeights) {
    // A class holds one border for the four sides, which would close a chevron or box a row.
    for (const field of BORDER_FIELDS) Reflect.deleteProperty(read, field)
    for (const property of Object.keys(kept))
      if (BORDER_PROPERTY.test(property))
        ignored[property] = 'a border on some sides only: set it on each layer'
  }
  const style = Object.fromEntries(Object.entries(read).filter(([field]) => owned.includes(field)))
  return { cssClass: { name, kind, style }, ignored }
}

/** The CSS of a class, from its fields and, for what they cannot say, as it was written. */
function classRule(
  cssClass: CSSClass,
  declarations: Record<string, string>,
  written: Record<string, string> = {}
): string {
  const held = { ...declarations }
  // Exported for auto layout, whose content starts at the top; as written, it stretches.
  if (
    !('align-items' in written) &&
    !('counterAxisAlign' in cssClass.style) &&
    'display' in written
  )
    Reflect.deleteProperty(held, 'align-items')
  if ('display' in written && written.display.startsWith('inline'))
    Reflect.deleteProperty(held, 'display')
  return cssRule(`.${cssClass.name}`, { ...written, ...held })
}

/** The document's classes as stylesheets, in the two places they take around a page's own. */
export interface ClassSheets {
  /** Classes as they were written, or as the file has them: a page's own rules win over them. */
  written: string
  /** Classes edited since they were written, which win over the rules a page was written with. */
  edited: string
}

/**
 * The document's classes, so HTML written later that names them lays out and inherits as it will
 * on the canvas. The page styles the classes in `own` itself: another page's class of the same name
 * is not the one it means.
 */
export async function documentClassSheets(
  graph: SceneGraph,
  own: ReadonlySet<string>
): Promise<ClassSheets> {
  const sheets: ClassSheets = { written: '', edited: '' }
  const classes = documentCSSClasses(graph)
  if (classes.length === 0) return sheets
  const { cssClassDeclarations } = await import('@kalka/dom-css/export')
  const authored = authoredClasses.get(graph)
  for (const cssClass of classes) {
    const known = authored?.get(cssClass.name)
    const edited = known !== undefined && !isEqual(known.style, cssClass.style)
    if (!edited && own.has(cssClass.name)) continue
    const rule = classRule(cssClass, cssClassDeclarations(cssClass), known?.declarations)
    sheets[edited ? 'edited' : 'written'] += `${rule}\n`
  }
  return sheets
}
