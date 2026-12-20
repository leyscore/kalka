import { uniq } from 'es-toolkit'

import type { SceneGraph } from './index'
import type { SceneNode } from './types'

/**
 * A prototype drawn from the screens themselves: a page's screens are its visible top-level
 * frames, minus breakpoint copies, and a button or link whose words name another screen (as
 * "Pricing" names the screen "Pricing", or "Sign in" the screen "Login") leads there. The map of
 * the flows is what the screens' interactions already say, laid out from where a presentation
 * starts.
 */

/** Screens whose tops are closer than this read as one row, left to right. */
const ROW_TOLERANCE = 160

/** Words a label carries at most to be a button or a link, not a sentence. */
const MAX_LABEL_WORDS = 4
const MAX_LABEL_LENGTH = 32

/** Text this large is a heading, which names a section rather than leading anywhere. */
const HEADING_FONT_SIZE = 28

/** The largest box read as a button around its label. */
const MAX_BUTTON = { width: 480, height: 120 }

/** How far up from a label the button that holds it is looked for. */
const BUTTON_DEPTH = 3

/**
 * Words that name the same screen in the languages Kalka speaks, by the concept. A screen called
 * "Accueil" is the home a "Home" link leads to.
 */
const SYNONYMS: Record<string, readonly string[]> = {
  home: ['home', 'accueil', 'inicio', 'startseite', 'index', 'landing', 'главная', 'home page'],
  login: [
    'login',
    'log in',
    'sign in',
    'signin',
    'connexion',
    'se connecter',
    'connecte toi',
    'anmelden',
    'iniciar sesion',
    'accedi',
    'zaloguj',
    'войти',
    'вход'
  ],
  signup: [
    'signup',
    'sign up',
    'register',
    'create account',
    'create an account',
    'inscription',
    's inscrire',
    'creer un compte',
    'registrieren',
    'registrarse',
    'registrati',
    'регистрация'
  ],
  pricing: ['pricing', 'prices', 'plans', 'tarifs', 'prix', 'preise', 'precios', 'prezzi', 'цены'],
  contact: ['contact', 'contact us', 'contactez nous', 'kontakt', 'contacto', 'contatti'],
  about: ['about', 'about us', 'a propos', 'qui sommes nous', 'uber uns', 'nosotros', 'chi siamo'],
  features: ['features', 'fonctionnalites', 'funktionen', 'caracteristicas', 'funzionalita'],
  dashboard: ['dashboard', 'tableau de bord', 'overview'],
  settings: ['settings', 'parametres', 'reglages', 'preferences', 'einstellungen', 'ajustes'],
  profile: ['profile', 'profil', 'my account', 'mon compte', 'account', 'compte'],
  cart: ['cart', 'basket', 'panier', 'warenkorb', 'carrito', 'carrello'],
  checkout: ['checkout', 'paiement', 'payment', 'kasse', 'pago', 'pagamento'],
  blog: ['blog', 'articles', 'news', 'actualites'],
  docs: ['docs', 'documentation', 'help', 'aide', 'support']
}

const CONCEPT_OF = new Map(
  Object.entries(SYNONYMS).flatMap(([concept, words]) => words.map((word) => [word, concept]))
)

/** Words in a screen's name that say what kind of frame it is, not which screen. */
const SCREEN_WORDS = new Set([
  'page',
  'screen',
  'ecran',
  'desktop',
  'web',
  'view',
  'vue',
  'mobile',
  'tablet',
  'phone',
  'v1',
  'v2',
  'v3'
])

/** Lowercase words without accents or punctuation, so "Se connecter →" reads "se connecter". */
export function normalizeLabel(text: string): string {
  return text
    .normalize('NFD')
    .replaceAll(/\p{M}/gu, '')
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/** What a label or screen name means: its concept when it has one, else its words. */
function meaning(words: string): string {
  return CONCEPT_OF.get(words) ?? words
}

/**
 * What a screen's name can be called by: each part of a name such as "Kalka – Pricing", without
 * the words that say it is a page or a size.
 */
function screenKeys(name: string): string[] {
  const parts = name.split(/\s[-–—|/:·]\s|[|/:]/)
  return uniq(
    parts.flatMap((part) => {
      const words = normalizeLabel(part)
        .split(' ')
        .filter((word) => word && !SCREEN_WORDS.has(word) && !/^\d+$/.test(word))
        .join(' ')
      return words ? [meaning(words)] : []
    })
  )
}

/** A page's screens: visible top-level frames that are not breakpoint copies, in reading order. */
export function pageScreens(graph: SceneGraph, pageId: string): SceneNode[] {
  return graph
    .getChildren(pageId)
    .filter(
      (node) =>
        node.visible &&
        !node.responsiveSource &&
        (node.type === 'FRAME' || node.type === 'COMPONENT')
    )
    .toSorted((a, b) => (Math.abs(a.y - b.y) > ROW_TOLERANCE ? a.y - b.y : a.x - b.x))
}

/** The screen a presentation starts at: the first flow's, the home screen, or the first one. */
export function startScreen(graph: SceneGraph, pageId: string): SceneNode | undefined {
  const screens = pageScreens(graph, pageId)
  const flow = screens
    .filter((screen) => screen.prototypeStartingPoint)
    .toSorted((a, b) =>
      (a.prototypeStartingPoint?.position ?? '') < (b.prototypeStartingPoint?.position ?? '')
        ? -1
        : 1
    )
    .at(0)
  return flow ?? homeScreen(screens)
}

function homeScreen(screens: readonly SceneNode[]): SceneNode | undefined {
  return screens.find((screen) => screenKeys(screen.name).includes('home')) ?? screens[0]
}

/**
 * The screen a label names: by its whole meaning ("Tarifs" names Pricing), else by the longest
 * screen name or synonym it holds as whole words ("Voir les tarifs" names Pricing too).
 */
function destinationOf(
  words: string,
  byMeaning: ReadonlyMap<string, SceneNode>
): SceneNode | undefined {
  const whole = byMeaning.get(meaning(words))
  if (whole) return whole
  const padded = ` ${words} `
  let best: { screen: SceneNode; length: number } | undefined
  for (const [key, screen] of byMeaning) {
    const phrases = SYNONYMS[key] ?? [key]
    for (const phrase of phrases)
      if (padded.includes(` ${phrase} `) && phrase.length > (best?.length ?? 0))
        best = { screen, length: phrase.length }
  }
  return best?.screen
}

/** A link the screens suggest: a layer that should lead to another screen. */
export interface SuggestedLink {
  /** The layer a click on leads there: the button around the label, or the label. */
  sourceId: string
  destinationId: string
  /** The words that named the screen. */
  label: string
}

function hasFill(node: SceneNode): boolean {
  return (
    node.fills.some((fill) => fill.visible && fill.opacity > 0) ||
    node.strokes.some((stroke) => stroke.visible && stroke.opacity > 0)
  )
}

/** The button a label sits in, a few levels up and inside its screen; the label otherwise. */
function clickTarget(graph: SceneGraph, label: SceneNode, screenId: string): SceneNode {
  let current = label
  for (let depth = 0; depth < BUTTON_DEPTH; depth++) {
    const parent = current.parentId ? graph.getNode(current.parentId) : undefined
    if (!parent || parent.id === screenId) break
    if (parent.width > MAX_BUTTON.width || parent.height > MAX_BUTTON.height) break
    // A button holds its label and maybe an icon, not a row of other links.
    const texts = parent.childIds.filter((id) => graph.getNode(id)?.type === 'TEXT')
    if (texts.length > 1) break
    if (parent.type === 'INSTANCE' || hasFill(parent) || parent.cornerRadius > 0) return parent
    current = parent
  }
  return label
}

/** Whether a click on the layer already does something: it or a layer around it, in its screen. */
function hasInteraction(graph: SceneGraph, node: SceneNode, screenId: string): boolean {
  const found = graph.closest(
    node.id,
    (current) => current.id === screenId || current.reactions.length > 0
  )
  return !!found && found.id !== screenId
}

function isLogo(node: SceneNode): boolean {
  return /\blogo\b/i.test(node.name)
}

/**
 * The links a page's screens suggest, for layers that lead nowhere yet: buttons and links whose
 * words name another screen, and logos, which lead home. At most one link per layer.
 */
export function suggestScreenLinks(graph: SceneGraph, pageId: string): SuggestedLink[] {
  const screens = pageScreens(graph, pageId)
  if (screens.length < 2) return []
  const byMeaning = new Map<string, SceneNode>()
  for (const screen of screens)
    for (const key of screenKeys(screen.name)) if (!byMeaning.has(key)) byMeaning.set(key, screen)
  const home = homeScreen(screens)
  const links: SuggestedLink[] = []
  const linked = new Set<string>()

  const add = (source: SceneNode, destination: SceneNode, label: string, screen: SceneNode) => {
    if (destination.id === screen.id || linked.has(source.id)) return
    if (hasInteraction(graph, source, screen.id)) return
    linked.add(source.id)
    links.push({ sourceId: source.id, destinationId: destination.id, label })
  }

  for (const screen of screens) {
    const visit = (node: SceneNode) => {
      if (!node.visible) return
      if (node.id !== screen.id && isLogo(node) && home) {
        add(node, home, node.name, screen)
        return
      }
      if (node.type === 'TEXT') {
        const words = normalizeLabel(node.text)
        if (
          words &&
          node.text.length <= MAX_LABEL_LENGTH &&
          words.split(' ').length <= MAX_LABEL_WORDS &&
          node.fontSize < HEADING_FONT_SIZE
        ) {
          const destination = destinationOf(words, byMeaning)
          if (destination) add(clickTarget(graph, node, screen.id), destination, node.text, screen)
        }
        return
      }
      for (const child of graph.getChildren(node.id)) visit(child)
    }
    visit(screen)
  }
  return links
}

/** One screen of the flow map, with how many clicks it is from the start. */
export interface FlowMapScreen {
  id: string
  name: string
  width: number
  height: number
  /** Clicks from the start; null when nothing leads to it. */
  depth: number | null
}

/** A way from one screen to another: what is clicked, and what it says. */
export interface FlowMapLink {
  from: string
  to: string
  sourceId: string
  label: string
  /** Opened over the screen rather than in its place. */
  overlay: boolean
}

export interface FlowMap {
  startId: string | null
  screens: FlowMapScreen[]
  links: FlowMapLink[]
}

/** The screen a layer belongs to among `ids`, through its breakpoint's primary if a copy. */
function primaryScreenOf(
  graph: SceneGraph,
  nodeId: string,
  ids: ReadonlySet<string>
): string | undefined {
  const top = graph.closest(nodeId, (current) => {
    const parent = current.parentId ? graph.getNode(current.parentId) : undefined
    return parent?.type === 'CANVAS'
  })
  if (!top) return undefined
  const id = top.responsiveSource ?? top.id
  return ids.has(id) ? id : undefined
}

/** The words a clickable layer shows, for the map to say what leads where. */
function labelOf(graph: SceneGraph, node: SceneNode): string {
  if (node.type === 'TEXT') return node.text.trim()
  for (const child of graph.getChildren(node.id)) {
    const text = labelOf(graph, child)
    if (text) return text
  }
  return ''
}

/**
 * The page's flows as a map: each screen, how many clicks it is from the start, and each way from
 * one screen to another its interactions give. Breakpoint copies count as their primary.
 */
export function prototypeFlowMap(graph: SceneGraph, pageId: string): FlowMap {
  const screens = pageScreens(graph, pageId)
  const ids = new Set(screens.map((screen) => screen.id))
  const links: FlowMapLink[] = []
  const seen = new Set<string>()
  for (const screen of screens) {
    const visit = (node: SceneNode) => {
      for (const reaction of node.reactions)
        for (const action of reaction.actions) {
          if (action.type !== 'NODE' || !action.destinationId) continue
          if (action.navigation === 'SCROLL_TO' || action.navigation === 'CHANGE_TO') continue
          const to = primaryScreenOf(graph, action.destinationId, ids)
          const key = `${screen.id}>${to}>${node.id}`
          if (!to || to === screen.id || seen.has(key)) continue
          seen.add(key)
          links.push({
            from: screen.id,
            to,
            sourceId: node.id,
            label: labelOf(graph, node) || node.name,
            overlay: action.navigation === 'OVERLAY'
          })
        }
      for (const child of graph.getChildren(node.id)) visit(child)
    }
    visit(screen)
  }

  const start = startScreen(graph, pageId)
  const depths = new Map<string, number>()
  if (start) {
    depths.set(start.id, 0)
    const queue = [start.id]
    // The queue grows as screens are reached; for-of visits the ones added too.
    for (const from of queue) {
      const depth = depths.get(from) ?? 0
      for (const link of links)
        if (link.from === from && !depths.has(link.to)) {
          depths.set(link.to, depth + 1)
          queue.push(link.to)
        }
    }
  }
  return {
    startId: start?.id ?? null,
    screens: screens.map((screen) => ({
      id: screen.id,
      name: screen.name,
      width: screen.width,
      height: screen.height,
      depth: depths.get(screen.id) ?? null
    })),
    links
  }
}
