import { isEqual } from 'es-toolkit'

import {
  ALL_ANIMATION_KEYFRAMES_CSS,
  cssClassDeclarations,
  cssClassStylesheet,
  HTML_TAG_RESET_CSS,
  layerKeyframesCSS
} from '@kalka/dom-css/export'
import { cssClassFromRule, parseClassRules, type ClassRule } from '@kalka/dom-css/import'
import {
  cssClassKind,
  documentCSSClasses,
  type CSSClass,
  type CSSClassKind,
  type SceneGraph
} from '@kalka/scene-graph'

const STYLES_HEADER = `/*
 * Styles every page of this Kalka document shares: the document's classes, which layers name in
 * their class attribute, after the rules below. A layer's own style stays inline.
 */
[hidden] {
  display: none !important;
}

/* Layers written as an h1, a list or a button draw as their own CSS says. */
${HTML_TAG_RESET_CSS}

/* The animations a layer's \`animation\` names, set from the Prototype tab. */
${ALL_ANIMATION_KEYFRAMES_CSS}
`

/**
 * `styles.css`: the shared rules, with those of the keys layers have on the timeline, then one rule
 * per class in the document's order.
 */
export function stylesFile(graph: SceneGraph): string {
  const keyframes = layerKeyframesCSS(graph.nodesSetting('style'))
  const shared = keyframes ? `${STYLES_HEADER}${keyframes}\n` : STYLES_HEADER
  const classes = cssClassStylesheet(documentCSSClasses(graph))
  return classes ? `${shared}\n${classes}` : shared
}

/** The class rules of `styles.css`, which pages rely on when they are read. */
export function readClassRules(text: string | undefined): ClassRule[] {
  return text === undefined ? [] : parseClassRules(text)
}

function usedKind(graph: SceneGraph, name: string): CSSClassKind {
  const user = graph.nodesSetting('htmlClasses').find((node) => node.htmlClasses.includes(name))
  return user ? cssClassKind(user) : 'box'
}

/**
 * The document's classes once its pages are read: one per rule of `styles.css`, in its order. A
 * class whose rule is as Kalka wrote it keeps the exact fields `project.json` saved; a rule edited
 * or added by hand becomes the class its declarations describe.
 */
export function reconcileClasses(graph: SceneGraph, rules: readonly ClassRule[]): void {
  const root = graph.getNode(graph.rootId)
  if (!root) return
  const saved = new Map(root.cssClasses.map((cssClass) => [cssClass.name, cssClass]))
  const classes: CSSClass[] = []
  for (const rule of rules) {
    if (classes.some((cssClass) => cssClass.name === rule.name)) continue
    const known = saved.get(rule.name)
    if (known && isEqual(cssClassDeclarations(known), rule.declarations)) classes.push(known)
    else classes.push(cssClassFromRule(rule, known?.kind ?? usedKind(graph, rule.name)))
  }
  graph.setNodeFieldsRaw(root.id, { cssClasses: classes })
}
