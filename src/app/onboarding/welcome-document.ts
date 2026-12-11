import { shallowRef } from 'vue'

import type { Fill, SceneGraph } from '@kalka/scene-graph'

import type { EditorStore } from '@/app/editor/active-store'

/**
 * The welcome as a design tab: a real document whose frames are the welcome's steps. The answers
 * draw on its layers as they are given, and each step glides the canvas to its frame, so the
 * first thing a person sees of Kalka is Kalka itself.
 */

/** The frames, in the welcome's order; the MCP screen shows on the agents' frame. */
export const WELCOME_BOARDS = ['start', 'about', 'design', 'ai'] as const
export type WelcomeBoard = (typeof WELCOME_BOARDS)[number]

export const WELCOME_BOARD_WIDTH = 1200
export const WELCOME_BOARD_HEIGHT = 760
const BOARD_GAP = 160

/** The same palette as the sample file's lessons: warm paper, ink, and the mark's blue. */
const PAPER = '#E7E7E3'
const CARD = '#F4F4F1'
const INK = '#121214'
const MUTED = '#6B6B70'
const LINE = '#D6D6D1'
const BLUE = '#2F5BEA'

export type WelcomeAgentState = 'looking' | 'ready' | 'setup' | 'missing' | 'desktop'

export interface WelcomeDocumentText {
  documentName: string
  boardNames: Record<WelcomeBoard, string>
  greeting: string
  intro: string
  note: string
  aboutTitle: string
  name: string
  role: string
  job: string
  team: string
  designTitle: string
  designs: readonly { id: string; label: string; hint: string; selected: boolean }[]
  aiTitle: string
  aiIntro: string
  agents: readonly { id: string; label: string; status: string; state: WelcomeAgentState }[]
}

function escape(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

/** The real mark, drawn as vector layers: the stem, the arm and the leg. */
function mark(size: number, color: string, id = 'Mark'): string {
  return `<svg id="${id}" aria-label="${id}" viewBox="14 14 72 72" width="${size}" height="${size}"><rect x="14" y="14" width="22" height="72" fill="${color}"/><path d="M40 50 L86 14 L86 50 Z" fill="${color}"/><path d="M40 50 A46 36 0 0 0 86 86 L86 50 Z" fill="${color}"/></svg>`
}

const DOT: Record<WelcomeAgentState, string> = {
  looking: LINE,
  ready: BLUE,
  setup: '#8FA6F3',
  missing: LINE,
  desktop: LINE
}

function header(step: number, title: string): string {
  return `<div id="Header" class="header"><div id="Brand" class="brand">${mark(22, BLUE)}<span class="brand-name">Kalka</span></div><span class="step">0${step}</span></div><h2 class="board-title">${escape(title)}</h2>`
}

/** The welcome's frames as a page of HTML, which the importer turns into editable layers. */
export function welcomeDocumentHTML(text: WelcomeDocumentText): string {
  const designs = text.designs
    .map(
      (design) =>
        `<div id="design-${design.id}" class="tile${design.selected ? ' on' : ''}"><span class="tile-title">${escape(design.label)}</span><span class="tile-hint">${escape(design.hint)}</span></div>`
    )
    .join('')
  const agents = text.agents
    .map(
      (agent) =>
        `<div id="agent-${agent.id}" class="agent"><div id="agent-${agent.id}-dot" class="dot" style="background:${DOT[agent.state]}"></div><span class="agent-name">${escape(agent.label)}</span><span class="agent-status">${escape(agent.status)}</span></div>`
    )
    .join('')
  const board = (id: WelcomeBoard, body: string) =>
    `<section id="${escape(text.boardNames[id])}" class="board">${body}</section>`
  return `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;display:flex;flex-direction:column;gap:${BOARD_GAP}px;font-family:Inter,sans-serif;color:${INK}}
.board{width:${WELCOME_BOARD_WIDTH}px;height:${WELCOME_BOARD_HEIGHT}px;box-sizing:border-box;background:${PAPER};padding:56px 72px 72px;display:flex;flex-direction:column;gap:28px;overflow:hidden}
.header{display:flex;align-items:center;justify-content:space-between}
.brand{display:flex;align-items:center;gap:10px}
.brand-name{font-size:16px;font-weight:600;letter-spacing:-0.2px}
.step{font-size:13px;font-weight:500;color:${MUTED};letter-spacing:0.5px}
.board-title{margin:40px 0 0;font-size:56px;line-height:60px;font-weight:600;letter-spacing:-2px}
.hero{flex:1;display:flex;flex-direction:column;justify-content:center;gap:28px}
.greeting{margin:0;font-size:96px;line-height:96px;font-weight:600;letter-spacing:-4px}
.intro{margin:0;font-size:22px;line-height:30px;color:${MUTED}}
.note{display:flex;align-items:center;gap:10px;font-size:14px;color:${MUTED}}
.note-line{width:28px;height:2px;background:${BLUE}}
.profile{display:flex;gap:32px;align-items:center;background:${CARD};border-radius:20px;padding:40px;width:720px}
.avatar{width:120px;height:120px;border-radius:24px;background:${BLUE};display:flex;align-items:center;justify-content:center}
.who{display:flex;flex-direction:column;gap:10px}
.name{font-size:40px;line-height:44px;font-weight:600;letter-spacing:-1.2px}
.role{font-size:18px;color:${MUTED}}
.chips{display:flex;gap:8px;margin-top:6px}
.chip{display:flex;padding:7px 14px;border-radius:999px;background:${PAPER};font-size:14px;font-weight:500}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:16px;width:900px}
.tile{display:flex;flex-direction:column;gap:6px;padding:28px;border-radius:18px;background:${CARD};border:2px solid ${CARD}}
.tile.on{border-color:${BLUE};background:#E4E9FB}
.tile-title{font-size:24px;font-weight:600;letter-spacing:-0.5px}
.tile-hint{font-size:16px;color:${MUTED}}
.agents{display:flex;gap:16px}
.agent{width:300px;display:flex;flex-direction:column;gap:14px;padding:28px;border-radius:18px;background:${CARD}}
.dot{width:12px;height:12px;border-radius:999px}
.agent-name{font-size:26px;font-weight:600;letter-spacing:-0.6px}
.agent-status{font-size:16px;color:${MUTED}}
.sub{margin:-12px 0 0;font-size:20px;line-height:28px;color:${MUTED};max-width:760px}
</style></head><body>
${board('start', `<div id="Header" class="header"><div id="Brand" class="brand">${mark(22, BLUE)}<span class="brand-name">Kalka</span></div><span class="step">01</span></div><div id="Hero" class="hero">${mark(120, BLUE, 'Logo')}<h1 class="greeting">${escape(text.greeting)}</h1><p class="intro">${escape(text.intro)}</p></div><div id="Note" class="note"><div class="note-line"></div><span>${escape(text.note)}</span></div>`)}
${board('about', `${header(2, text.aboutTitle)}<div id="Profile" class="profile"><div id="Avatar" class="avatar">${mark(56, '#EFEFEC', 'Avatar mark')}</div><div id="Who" class="who"><span class="name">${escape(text.name)}</span><span class="role">${escape(text.role)}</span><div id="Chips" class="chips"><div id="Job" class="chip"><span>${escape(text.job)}</span></div><div id="Team" class="chip"><span>${escape(text.team)}</span></div></div></div></div>`)}
${board('design', `${header(3, text.designTitle)}<div id="Designs" class="grid">${designs}</div>`)}
${board('ai', `${header(4, text.aiTitle)}<p class="sub">${escape(text.aiIntro)}</p><div id="Agents" class="agents">${agents}</div>`)}
</body></html>`
}

/** Where the answers draw: the text layers and frames the welcome changes as it goes. */
export interface WelcomeLayers {
  boards: Record<WelcomeBoard, string>
  greeting: string | null
  name: string | null
  role: string | null
  job: string | null
  team: string | null
  designs: Record<string, string>
  agentStatus: Record<string, string>
  agentDots: Record<string, string>
}

/**
 * The importer lays the page out as one desktop frame. Its sections become frames of their own,
 * side by side on the page like a designer's boards, and the layers the welcome changes are found
 * by the text they start with.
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
      x: index * (WELCOME_BOARD_WIDTH + BOARD_GAP),
      y: 0,
      name: text.boardNames[id]
    })
    boards[id] = section.id
  })
  if (desktop) graph.deleteNode(desktop.id)

  const texts = (rootId: string | undefined) => {
    const found: { id: string; text: string; parent: string }[] = []
    const walk = (id: string) => {
      for (const child of graph.getChildren(id)) {
        if (child.type === 'TEXT')
          found.push({ id: child.id, text: child.text, parent: graph.getNode(id)?.name ?? '' })
        else walk(child.id)
      }
    }
    if (rootId) walk(rootId)
    return found
  }
  const byText = (rootId: string | undefined, value: string) =>
    texts(rootId).find((node) => node.text === value)?.id ?? null
  const inFrame = (rootId: string | undefined, frame: string) =>
    texts(rootId).find((node) => node.parent === frame)?.id ?? null
  const frameNamed = (rootId: string | undefined, name: string): string | null => {
    if (!rootId) return null
    for (const child of graph.getChildren(rootId)) {
      if (child.name === name) return child.id
      const found = frameNamed(child.id, name)
      if (found) return found
    }
    return null
  }

  const designs: Record<string, string> = {}
  for (const design of text.designs) {
    const id = frameNamed(boards.design, `design-${design.id}`)
    if (id) designs[design.id] = id
  }
  const agentStatus: Record<string, string> = {}
  const agentDots: Record<string, string> = {}
  for (const agent of text.agents) {
    const frame = frameNamed(boards.ai, `agent-${agent.id}`)
    const status = frame ? texts(frame).find((node) => node.text === agent.status) : undefined
    if (status) agentStatus[agent.id] = status.id
    const dot = frameNamed(boards.ai, `agent-${agent.id}-dot`)
    if (dot) agentDots[agent.id] = dot
  }
  return {
    boards,
    greeting: byText(boards.start, text.greeting),
    name: byText(boards.about, text.name),
    role: byText(boards.about, text.role),
    job: inFrame(boards.about, 'Job'),
    team: inFrame(boards.about, 'Team'),
    designs,
    agentStatus,
    agentDots
  }
}

export interface WelcomeDocument {
  tabId: string
  store: EditorStore
  layers: WelcomeLayers
}

/** The welcome's tab while the welcome is open. */
export const welcomeDocument = shallowRef<WelcomeDocument | null>(null)

/** A colour as the scene graph keeps it, from a `#RRGGBB` string. */
export function solidFill(hex: string): Fill {
  const value = Number.parseInt(hex.slice(1), 16)
  return {
    type: 'SOLID',
    color: {
      r: ((value >> 16) & 255) / 255,
      g: ((value >> 8) & 255) / 255,
      b: (value & 255) / 255,
      a: 1
    },
    opacity: 1,
    visible: true,
    blendMode: 'NORMAL'
  }
}

export const WELCOME_COLORS = { paper: PAPER, card: CARD, blue: BLUE, tint: '#E4E9FB', dot: DOT }
