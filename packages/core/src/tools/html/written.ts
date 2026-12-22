import {
  documentCSSClasses,
  keepsWrittenHTML,
  type SceneGraph,
  type WrittenHTML
} from '@kalka/scene-graph'

import { styleSheets } from '#core/tools/html/page-css'

/** Whether `html` names a class of the document that it does not style itself. */
async function usesDocumentClasses(graph: SceneGraph, html: string): Promise<boolean> {
  const { parseClassRules } = await import('@kalka/dom-css/import')
  const own = new Set(parseClassRules(styleSheets(html)).map((rule) => rule.name))
  const names = [...html.matchAll(/\sclass\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)].flatMap(
    // One of the three holds the value; the others are undefined, which joins as nothing.
    ([, ...values]) => values.join(' ').split(/\s+/)
  )
  const known = new Set(documentCSSClasses(graph).map((cssClass) => cssClass.name))
  return names.some((name) => known.has(name) && !own.has(name))
}

/**
 * The code to keep for `html`, or null when it is not kept. A page is drawn from its own code
 * alone, so the document's classes come along when it uses them.
 */
export async function keptCode(
  graph: SceneGraph,
  html: string,
  classSheet: string
): Promise<WrittenHTML | null> {
  if (!keepsWrittenHTML()) return null
  const shared = classSheet !== '' && (await usesDocumentClasses(graph, html))
  return { html: shared ? `<style>\n${classSheet}\n</style>\n${html}` : html }
}
