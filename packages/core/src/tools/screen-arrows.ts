import * as v from 'valibot'

import {
  linkableScreenOf,
  linkedWith,
  MAX_ARROW_LABEL,
  screenArrowChanges,
  screenArrows,
  type SceneGraph,
  type ScreenArrow
} from '@kalka/scene-graph'

import type { FigmaAPI } from '#core/figma-api'
import { flag, nodeIdInput, text } from '#core/tools/input'
import { notFound, type ToolFailure } from '#core/tools/layers'
import { RUN, defineTool } from '#core/tools/schema'

/** The page a layer is on. */
function pageOf(graph: SceneGraph, nodeId: string): string | undefined {
  return graph.closest(nodeId, ({ type }) => type === 'CANVAS')?.id
}

/** The arrows of a page as agents read and write them, with the names of the screens. */
function listed({ graph }: FigmaAPI, pageId: string) {
  const name = (id: string) => graph.getNode(id)?.name ?? ''
  const links = screenArrows(graph, pageId).map(({ from, to, label }) => ({
    from,
    from_name: name(from),
    to,
    to_name: name(to),
    ...(label ? { label } : {})
  }))
  return { page_id: pageId, links }
}

export const linkScreens = defineTool({
  name: 'link_screens',
  description:
    'Draw arrows between screens on the canvas, each with a short label, to show how the pages ' +
    'of a site or an app fit together. Call it once when you design a site map or several ' +
    'screens, after creating them, with every link at the same time. Arrows follow the screens ' +
    'when they move and are never exported to HTML or images. They read best with the home ' +
    'screen first and each level of pages in a row under it or in a column beside it, 200 px or ' +
    'more apart. What a click does when presenting is set with set_interactions instead.',
  execution: RUN.properties,
  requiresCanvasKit: false,
  input: v.strictObject({
    links: v.pipe(
      v.array(
        v.strictObject({
          from: nodeIdInput,
          to: nodeIdInput,
          label: v.optional(
            v.pipe(
              text('What leads there, in one to four words, such as "Sign in"'),
              v.maxLength(MAX_ARROW_LABEL)
            )
          )
        })
      ),
      v.description(
        'Links by screen ID, all on one page; linking two screens again changes the label'
      )
    ),
    replace: v.optional(
      flag('Remove the other arrows of the page; with no links, removes all of the current page')
    )
  }),
  execute: (figma, { links, replace = false }) => {
    const { graph } = figma
    const first = links.at(0)
    const pageId = (first && pageOf(graph, first.from)) ?? figma.currentPageId
    let arrows: ScreenArrow[] = replace ? [] : screenArrows(graph, pageId)
    for (const { from, to, label } of links) {
      const ends: string[] = []
      for (const id of [from, to]) {
        const screen = linkableScreenOf(graph, id)
        if (!screen) return notFound(id, 'Screen')
        if (pageOf(graph, id) !== pageId) return elsewhere(id)
        ends.push(screen.id)
      }
      const [source, target] = ends
      if (source === target) return { error: `"${from}" and "${to}" are in the same screen` }
      arrows = linkedWith(arrows, { from: source, to: target, label })
    }
    graph.updateNode(pageId, screenArrowChanges(graph, pageId, arrows))
    return listed(figma, pageId)
  }
})

const elsewhere = (id: string): ToolFailure => ({
  error: `Screen "${id}" is on another page. Arrows link the screens of one page`
})

export const getScreenLinks = defineTool({
  name: 'get_screen_links',
  description:
    'Read the arrows between the screens of the current page: which screen leads to which, and ' +
    'the label of each. They show how a site or an app fits together.',
  execution: RUN.read,
  requiresCanvasKit: false,
  input: v.strictObject({}),
  execute: (figma) => listed(figma, figma.currentPageId)
})
