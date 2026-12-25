import { toRaw } from 'vue'

import type { Editor } from '@kalka/core/editor'
import {
  isScreenOfPage,
  projectPagesText,
  type ProjectKind,
  type ProjectPage,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'
import { colorToFill } from '@kalka/scene-graph/color'

import DRAW_PROMPT from './draw-prompt.md?raw'

const SCREEN_SIZES = {
  desktop: { width: 1440, height: 1024 },
  phone: { width: 390, height: 844 }
} as const

export const screenSizeOf = (kind: ProjectKind | null) =>
  SCREEN_SIZES[kind === 'mobile' ? 'phone' : 'desktop']

/** The screens of the document: what sits on its canvas pages. */
function screensOf(graph: SceneGraph): SceneNode[] {
  return graph
    .getPages()
    .flatMap((canvas) => graph.getChildren(canvas.id))
    .filter(({ type }) => type === 'FRAME')
}

/** The screen each page of the plan is drawn as, by page id; a page not drawn yet has none. */
export function drawnPages(graph: SceneGraph, pages: readonly ProjectPage[]): Map<string, string> {
  if (pages.length === 0) return new Map()
  const screens = screensOf(graph)
  return new Map(
    pages.flatMap((page): [string, string][] => {
      const screen = screens.find(({ name }) => isScreenOfPage(name, page))
      return screen ? [[page.id, screen.id]] : []
    })
  )
}

/** What an agent is asked, to draw pages of the plan. */
export function drawPagesPrompt(pages: readonly ProjectPage[], kind: ProjectKind | null): string {
  return DRAW_PROMPT.replace('{width}', String(screenSizeOf(kind).width)).replace('{pages}', () =>
    projectPagesText(pages)
  )
}

const GAP = 200
/** Two greys, so that sections one above the other tell apart. */
const SECTION_GREYS = ['#F4F4F5', '#E9E9EC'] as const

type Canvas = Pick<Editor, 'createShape' | 'graph' | 'select' | 'state' | 'undo'>

/**
 * Puts an empty screen for a page on the canvas, right of what is there, with an empty frame for
 * each of its sections to draw in. One undo step; returns the screen's id.
 */
export function placeEmptyScreen(
  editor: Canvas,
  page: ProjectPage,
  kind: ProjectKind | null
): string {
  const { width, height } = screenSizeOf(kind)
  const others = toRaw(editor.graph).getChildren(editor.state.currentPageId)
  const x = others.length > 0 ? Math.max(...others.map((node) => node.x + node.width)) + GAP : 0
  const y = others.length > 0 ? Math.min(...others.map((node) => node.y)) : 0
  const id = editor.undo.runBatch('Add empty screen', () => {
    const screen = editor.createShape('FRAME', x, y, width, height, undefined, page.name)
    const top = (index: number) => Math.round((height * index) / page.sections.length)
    page.sections.forEach(({ name }, index) => {
      const grey = SECTION_GREYS[index % SECTION_GREYS.length]
      const size = top(index + 1) - top(index)
      editor.createShape('FRAME', 0, top(index), width, size, screen, name, {
        fills: [colorToFill(grey)]
      })
    })
    return screen
  })
  editor.select([id])
  return id
}
