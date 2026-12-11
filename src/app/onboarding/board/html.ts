import { pixelAvatarGrid, seedIndex } from '@/app/collab/avatar'

import { agentLogoSVG } from './logos'
import {
  CREATURE_COLORS,
  CREATURE_PIXEL,
  NIGHT,
  WELCOME_BOARD_GAP,
  WELCOME_BOARD_HEIGHT,
  WELCOME_BOARD_WIDTH
} from './palette'

/** What each agent is started with in a terminal, shown on its card. */
const AGENT_COMMANDS: Record<string, string> = {
  'claude-code': 'claude',
  codex: 'codex',
  'gemini-cli': 'gemini'
}

export const WELCOME_BOARDS = ['start', 'about', 'design', 'ai'] as const
export type WelcomeBoard = (typeof WELCOME_BOARDS)[number]

export type WelcomeAgentState = 'looking' | 'ready' | 'setup' | 'missing' | 'desktop'

/** Everything the welcome's frames say, in the person's language and with their answers. */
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

/** What a layer is in the welcome's page: the tags a designer sees in the layers panel. */
const TAGS = ['<section>', 'display: flex', 'gap: 24px', 'font: 600 128px Inter']

export const AGENT_DOT: Record<WelcomeAgentState, string> = {
  looking: NIGHT.faint,
  ready: NIGHT.blueSoft,
  setup: NIGHT.blue,
  missing: NIGHT.line,
  desktop: NIGHT.faint
}

function escape(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

/** A creature's color, the same for the same name everywhere. */
export function creatureColor(seed: string): string {
  return CREATURE_COLORS[seedIndex(seed, CREATURE_COLORS.length)] ?? NIGHT.blue
}

/** The real mark, as vector layers: the stem, the arm and the leg. */
function mark(size: number, color: string, name = 'Mark'): string {
  return `<svg id="${name}" aria-label="${name}" viewBox="14 14 72 72" width="${size}" height="${size}"><rect x="14" y="14" width="22" height="72" fill="${color}"/><path d="M40 50 L86 14 L86 50 Z" fill="${color}"/><path d="M40 50 A46 36 0 0 0 86 86 L86 50 Z" fill="${color}"/></svg>`
}

/** A pixel creature drawn as layers, one per pixel, so a new name redraws it on the canvas. */
function creature(seed: string, pixel: number, name = 'Creature'): string {
  const color = creatureColor(seed)
  const rows = pixelAvatarGrid(seed)
    .map(
      (row, index) =>
        `<div id="Row ${index + 1}" class="px-row">${row
          .map(
            (on) =>
              `<div class="px" style="width:${pixel}px;height:${pixel}px;background:${on ? color : 'transparent'}"></div>`
          )
          .join('')}</div>`
    )
    .join('')
  return `<div id="${name}" class="creature">${rows}</div>`
}

/** Stars on a fixed pseudo-random pattern, never `Math.random`, so each frame looks the same. */
function stars(count: number, seed: number): string {
  let state = seed
  const next = () => {
    state = (state * 1103515245 + 12345) % 2147483648
    return state / 2147483648
  }
  return Array.from({ length: count }, () => {
    const size = [3, 4, 6][Math.floor(next() * 3)] ?? 4
    const left = Math.floor(next() * (WELCOME_BOARD_WIDTH - 20))
    const top = Math.floor(next() * (WELCOME_BOARD_HEIGHT - 20))
    const opacity = (0.25 + next() * 0.65).toFixed(2)
    return `<div class="star" style="left:${left}px;top:${top}px;width:${size}px;height:${size}px;opacity:${opacity}"></div>`
  }).join('')
}

function header(step: number): string {
  return `<div id="Header" class="header"><div id="Brand" class="brand">${mark(26, NIGHT.mark)}<span class="brand-name">Kalka</span></div><span class="step">0${step} / 04</span></div>`
}

/** A text the welcome changes, in a frame of its own name so it can be found again. */
function slot(name: string, className: string, text: string): string {
  return `<div id="${name}" class="${className}"><span>${escape(text)}</span></div>`
}

const ILLUSTRATIONS: Record<string, string> = {
  websites: `<div id="Browser" class="ill browser"><div class="bar"><i></i><i></i><i></i></div><div class="hero-line w80"></div><div class="hero-line w55"></div><div class="btn-line"></div></div>`,
  apps: `<div id="Phone" class="ill phone"><div class="notch"></div><div class="hero-line w80"></div><div class="row-line"></div><div class="row-line"></div><div class="row-line short"></div></div>`,
  brand: `<div id="Post" class="ill post"><span class="post-type">Aa</span><div class="post-block"></div></div>`,
  systems: `<div id="Tokens" class="ill tokens"><div class="sw" style="background:${NIGHT.blue}"></div><div class="sw" style="background:#FF8A4C"></div><div class="sw" style="background:#F5C04A"></div><div class="sw" style="background:#A38BFF"></div><div class="sw" style="background:${NIGHT.ink}"></div><div class="sw" style="background:#5CCBF5"></div></div>`
}

const STYLE = `
body{margin:0;display:flex;flex-direction:column;gap:${WELCOME_BOARD_GAP}px;font-family:Inter,sans-serif;color:${NIGHT.ink}}
.board{position:relative;width:${WELCOME_BOARD_WIDTH}px;height:${WELCOME_BOARD_HEIGHT}px;box-sizing:border-box;background:linear-gradient(180deg,${NIGHT.top} 0%,${NIGHT.bottom} 100%);overflow:hidden}
.sky{position:absolute;left:0;top:0;width:${WELCOME_BOARD_WIDTH}px;height:${WELCOME_BOARD_HEIGHT}px}
.star{position:absolute;background:${NIGHT.star}}
.content{position:absolute;left:0;top:0;width:${WELCOME_BOARD_WIDTH}px;height:${WELCOME_BOARD_HEIGHT}px;box-sizing:border-box;padding:64px 96px 80px;display:flex;flex-direction:column;gap:40px}
.header{display:flex;align-items:center;justify-content:space-between}
.brand{display:flex;align-items:center;gap:12px}
.brand-name{font-size:20px;font-weight:600;letter-spacing:-0.3px}
.step{font-size:15px;font-weight:500;letter-spacing:1.5px;color:${NIGHT.muted}}
.hero{flex:1;display:flex;flex-direction:column;justify-content:center;gap:36px}
.greeting{display:flex;font-size:136px;line-height:128px;font-weight:600;letter-spacing:-7px}
.intro{display:flex;font-size:28px;line-height:36px;color:${NIGHT.muted}}
.tags{display:flex;gap:12px}
.tag{display:flex;padding:9px 16px;border-radius:10px;background:${NIGHT.card};border:1px solid ${NIGHT.line};font-size:17px;font-weight:500;color:#C9D3FF}
.note{display:flex;align-items:center;gap:14px;font-size:17px;color:${NIGHT.muted}}
.note-bar{width:36px;height:3px;background:${NIGHT.blue}}
.title{display:flex;font-size:84px;line-height:84px;font-weight:600;letter-spacing:-4px}
.sub{display:flex;font-size:26px;line-height:34px;color:${NIGHT.muted};width:900px}
.profile{display:flex;align-items:center;gap:56px;margin-top:40px}
.portrait{display:flex;padding:36px;border-radius:36px;background:${NIGHT.card};border:1px solid ${NIGHT.line}}
.creature{display:flex;flex-direction:column}
.px-row{display:flex}
.who{display:flex;flex-direction:column;gap:18px}
.name{display:flex;font-size:104px;line-height:104px;font-weight:600;letter-spacing:-5px}
.role{display:flex;font-size:30px;color:${NIGHT.muted}}
.chips{display:flex;gap:12px;margin-top:8px}
.chip{display:flex;padding:12px 22px;border-radius:999px;background:${NIGHT.blue};font-size:22px;font-weight:600}
.chip.ghost{background:transparent;border:2px solid ${NIGHT.line};color:${NIGHT.ink}}
.cursor{position:absolute;left:820px;top:640px;display:flex;align-items:flex-start;gap:6px}
.cursor-tag{display:flex;padding:8px 14px;border-radius:999px;font-size:20px;font-weight:600;color:#0B0F24;margin-top:26px}
.grid{display:flex;flex-wrap:wrap;gap:24px;width:1248px}
.tile{display:flex;align-items:center;justify-content:space-between;width:612px;height:260px;box-sizing:border-box;padding:40px;border-radius:32px;background:${NIGHT.card};border:2px solid ${NIGHT.line}}
.tile.on{background:${NIGHT.cardOn};border-color:${NIGHT.blue}}
.tile-text{display:flex;flex-direction:column;gap:12px;width:300px}
.tile-title{font-size:38px;font-weight:600;letter-spacing:-1.2px}
.tile-hint{font-size:20px;line-height:28px;color:${NIGHT.muted}}
.ill{display:flex;flex-direction:column;gap:10px;border-radius:16px;background:#0A123A;border:1px solid ${NIGHT.line}}
.browser{width:220px;height:160px;padding:14px;box-sizing:border-box}
.bar{display:flex;gap:6px;margin-bottom:8px}
.bar i{width:9px;height:9px;border-radius:9px;background:${NIGHT.line}}
.hero-line{height:14px;border-radius:7px;background:${NIGHT.blueSoft}}
.w80{width:80%}.w55{width:55%;background:${NIGHT.line}}
.btn-line{width:70px;height:22px;border-radius:7px;background:${NIGHT.blue};margin-top:10px}
.phone{width:112px;height:190px;padding:16px 14px;box-sizing:border-box;border-radius:24px}
.notch{width:36px;height:8px;border-radius:8px;background:${NIGHT.line};align-self:center;margin-bottom:8px}
.row-line{height:20px;border-radius:7px;background:${NIGHT.line}}
.row-line.short{width:60%}
.post{width:170px;height:170px;padding:18px;box-sizing:border-box;background:#FF8A4C;border:none;justify-content:space-between}
.post-type{font-size:64px;line-height:64px;font-weight:700;letter-spacing:-3px;color:#0B0F24}
.post-block{width:60px;height:14px;border-radius:7px;background:#0B0F24}
.tokens{flex-direction:row;flex-wrap:wrap;width:190px;padding:18px;box-sizing:border-box;gap:12px}
.sw{width:42px;height:42px;border-radius:12px}
.agents{display:flex;gap:24px;margin-top:24px}
.agent{display:flex;flex-direction:column;gap:28px;width:400px;box-sizing:border-box;padding:40px;border-radius:32px;background:${NIGHT.card};border:2px solid ${NIGHT.line}}
.agent-head{display:flex;align-items:center;gap:18px}
.terminal{display:flex;align-items:flex-start;gap:14px;height:210px;box-sizing:border-box;padding:30px 28px;border-radius:20px;background:${NIGHT.top};border:2px solid ${NIGHT.line}}
.prompt{display:flex;font-size:30px;font-weight:600;color:${NIGHT.blueSoft}}
.command{display:flex;font-size:30px;font-weight:500;color:${NIGHT.ink}}
.caret{width:14px;height:32px;border-radius:3px;background:${NIGHT.blueSoft}}
.agent-name{display:flex;font-size:36px;font-weight:600;letter-spacing:-1.5px}
.status{display:flex;align-items:center;gap:12px}
.dot{width:14px;height:14px;border-radius:14px}
.agent-status{display:flex;font-size:20px;color:${NIGHT.muted}}
`

/** The welcome's frames as a page of HTML, which the importer turns into editable layers. */
export function welcomeDocumentHTML(text: WelcomeDocumentText): string {
  const sky = (seed: number) => `<div id="Sky" class="sky">${stars(46, seed)}</div>`
  const board = (id: WelcomeBoard, seed: number, body: string) =>
    `<section id="${escape(text.boardNames[id])}" class="board">${sky(seed)}<div id="Content" class="content">${body}</div></section>`
  const tags = TAGS.map((tag) => `<div class="tag"><span>${escape(tag)}</span></div>`).join('')
  const designs = text.designs
    .map(
      (design) =>
        `<div id="${escape(design.label)}" class="tile${design.selected ? ' on' : ''}"><div class="tile-text"><span class="tile-title">${escape(design.label)}</span><span class="tile-hint">${escape(design.hint)}</span></div>${ILLUSTRATIONS[design.id] ?? ''}</div>`
    )
    .join('')
  const agents = text.agents
    .map(
      (agent) =>
        `<div id="${escape(agent.label)}" class="agent"><div id="Head" class="agent-head">${agentLogoSVG(agent.id, 56)}<span class="agent-name">${escape(agent.label)}</span></div><div id="Terminal" class="terminal"><div id="Prompt" class="prompt"><span>›</span></div>${slot('Command', 'command', AGENT_COMMANDS[agent.id] ?? agent.id)}<div id="Caret" class="caret"></div></div><div id="Status" class="status"><div id="Dot" class="dot" style="background:${AGENT_DOT[agent.state]}"></div>${slot('Status text', 'agent-status', agent.status)}</div></div>`
    )
    .join('')
  const color = creatureColor(text.name)
  return `<!doctype html><html><head><meta charset="utf-8"><style>${STYLE}</style></head><body>
${board('start', 7, `${header(1)}<div id="Hero" class="hero">${mark(132, NIGHT.mark, 'Logo')}${slot('Greeting', 'greeting', text.greeting)}${slot('Intro', 'intro', text.intro)}<div id="Tags" class="tags">${tags}</div></div><div id="Note" class="note"><div class="note-bar"></div><span>${escape(text.note)}</span></div>`)}
${board('about', 19, `${header(2)}${slot('Title', 'title', text.aboutTitle)}<div id="Profile" class="profile"><div id="Portrait" class="portrait">${creature(text.name, CREATURE_PIXEL)}</div><div id="Who" class="who">${slot('Name', 'name', text.name)}${slot('Role', 'role', text.role)}<div id="Chips" class="chips">${slot('Job', 'chip', text.job)}${slot('Team', 'chip ghost', text.team)}</div></div></div><div id="Cursor" class="cursor"><div id="Pointer" style="width:20px;height:20px;background:${color};border-radius:2px 50% 50% 50%"></div>${slot('Cursor tag', 'cursor-tag', text.name).replace('class="cursor-tag"', `class="cursor-tag" style="background:${color}"`)}</div>`)}
${board('design', 31, `${header(3)}${slot('Title', 'title', text.designTitle)}<div id="Designs" class="grid">${designs}</div>`)}
${board('ai', 43, `${header(4)}${slot('Title', 'title', text.aiTitle)}${slot('Intro', 'sub', text.aiIntro)}<div id="Agents" class="agents">${agents}</div>`)}
</body></html>`
}
