import type { SceneGraph } from '@kalka/scene-graph'

import { WELCOME_BOARDS, type WelcomeBoard, type WelcomeDocumentText } from './html'
import { WELCOME_BOARD_GAP, WELCOME_BOARD_WIDTH } from './palette'

/** Where the answers draw: the text layers and frames the welcome changes as it goes. */
export interface WelcomeLayers {
  boards: Record<WelcomeBoard, string>
  greeting: string | null
  name: string | null
  role: string | null
  job: string | null
  team: string | null
  cursorTag: string | null
  cursorTagFrame: string | null
  pointer: string | null
  /** The person's creature, pixel by pixel, row after row. */
  portrait: string[]
  designs: Record<string, string>
  agentStatus: Record<string, string>
  agentDots: Record<string, string>
}

export type WelcomeTextKey = 'greeting' | 'name' | 'role' | 'job' | 'team' | 'cursorTag'

function frameNamed(graph: SceneGraph, rootId: string | undefined, name: string): string | null {
  if (!rootId) return null
  for (const child of graph.getChildren(rootId)) {
    if (child.name === name) return child.id
    const found = frameNamed(graph, child.id, name)
    if (found) return found
  }
  return null
}

function firstText(graph: SceneGraph, rootId: string | null): string | null {
  if (!rootId) return null
  for (const child of graph.getChildren(rootId)) {
    if (child.type === 'TEXT') return child.id
    const found = firstText(graph, child.id)
    if (found) return found
  }
  return null
}

/**
 * The importer lays the page out as one desktop frame. Its sections become frames of their own,
 * side by side on the page like a designer's boards, and the layers the welcome changes are found
 * by the frames that hold them.
 */
export function arrangeWelcomeGraph(graph: SceneGraph, text: WelcomeDocumentText): WelcomeLayers {
  const page = graph.getPages().at(0)
  if (!page) throw new Error('The welcome document has no page')
  graph.updateNode(page.id, { name: text.documentName })
  const desktop = graph.getChildren(page.id).at(0)
  const sections = desktop ? graph.getChildren(desktop.id) : []
  const boards = {} as Record<WelcomeBoard, string>
  WELCOME_BOARDS.forEach((id, index) => {
    const section = sections.at(index)
    if (!section) return
    graph.reparentNode(section.id, page.id)
    graph.updateNode(section.id, {
      x: index * (WELCOME_BOARD_WIDTH + WELCOME_BOARD_GAP),
      y: 0,
      name: text.boardNames[id]
    })
    boards[id] = section.id
  })
  if (desktop) graph.deleteNode(desktop.id)

  const textOf = (board: WelcomeBoard, frame: string) =>
    firstText(graph, frameNamed(graph, boards[board], frame))
  const portraitFrame = frameNamed(
    graph,
    frameNamed(graph, boards.about, 'Portrait') ?? undefined,
    'Creature'
  )
  const portrait = portraitFrame
    ? graph
        .getChildren(portraitFrame)
        .flatMap((row) => graph.getChildren(row.id).map((cell) => cell.id))
    : []

  const designs: Record<string, string> = {}
  const tiles = graph.getChildren(frameNamed(graph, boards.design, 'Designs') ?? '')
  text.designs.forEach((design, index) => {
    const tile = tiles.at(index)
    if (tile) designs[design.id] = tile.id
  })
  const agentStatus: Record<string, string> = {}
  const agentDots: Record<string, string> = {}
  const cards = graph.getChildren(frameNamed(graph, boards.ai, 'Agents') ?? '')
  text.agents.forEach((agent, index) => {
    const card = cards.at(index)
    if (!card) return
    const status = firstText(graph, frameNamed(graph, card.id, 'Status text'))
    if (status) agentStatus[agent.id] = status
    const dot = frameNamed(graph, card.id, 'Dot')
    if (dot) agentDots[agent.id] = dot
  })
  const cursorTagFrame = frameNamed(graph, boards.about, 'Cursor tag')
  return {
    boards,
    greeting: textOf('start', 'Greeting'),
    name: textOf('about', 'Name'),
    role: textOf('about', 'Role'),
    job: textOf('about', 'Job'),
    team: textOf('about', 'Team'),
    cursorTag: firstText(graph, cursorTagFrame),
    cursorTagFrame,
    pointer: frameNamed(graph, boards.about, 'Pointer'),
    portrait,
    designs,
    agentStatus,
    agentDots
  }
}
