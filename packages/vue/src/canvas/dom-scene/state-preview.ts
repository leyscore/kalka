import { groupBy, uniq } from 'es-toolkit'
import { onScopeDispose, watch, type Ref } from 'vue'

import { fontManager } from '@kalka/core/text'
import { writtenPageSize } from '@kalka/dom-css/export'
import {
  editWritten,
  writtenWindowHeight,
  type SceneGraph,
  type SceneNode,
  type StateCase,
  type WrittenHTML
} from '@kalka/scene-graph'

import { clipEnd, playClips } from './clips'
import { addEveryArtboardFont, offerArtboardFonts } from './fonts'
import { createArtboardFrame } from './frame'
import { rewriteSheets, writtenPage } from './written'

/** A page to show in one of its states or playing, which the canvas never shows by itself. */
export interface PreviewedState {
  graph: SceneGraph
  artboard: SceneNode
  /** The code to show, which may be a value still being picked. */
  written: WrittenHTML
  when: Pick<StateCase, 'states'>
  /** Whether what moves in it does. */
  plays: boolean
  /** The window's width. */
  width: number
}

const STATE_ATTR = 'data-kalka-state'

/** Pseudo-classes that hold for the elements around the one they are asked of. */
const SHARED_STATES = new Set(['hover', 'active', 'focus-within'])

/** Has a rule for `:hover` apply to an element said to be under the pointer. */
function answerStates(css: string, names: Iterable<string>): string {
  let answered = css
  for (const name of names) {
    // Neither the class `md\:hover` nor the question `(hover:hover)` is the state.
    const asked = new RegExp(`(?<!\\\\|hover):${name}(?![-\\w(])`, 'gi')
    answered = answered.replace(asked, `:is(:${name},[${STATE_ATTR}~="${name}"])`)
  }
  return answered
}

function markStates(page: Document, names: ReadonlySet<string>): void {
  for (const element of page.querySelectorAll(`[${STATE_ATTR}]`)) {
    const shared = (element.getAttribute(STATE_ATTR) ?? '')
      .split(' ')
      .filter((name) => names.has(name) && SHARED_STATES.has(name))
    for (let around = element.parentElement; around; around = around.parentElement) {
      const own = around.getAttribute(STATE_ATTR)?.split(' ') ?? []
      if (shared.length > 0) around.setAttribute(STATE_ATTR, uniq([...own, ...shared]).join(' '))
    }
  }
}

/** The page of a state, its elements marked as being in it. */
export function statePage(
  { graph, artboard, written, when, plays, width }: PreviewedState,
  owner: Document
): Document | null {
  const byElement = groupBy(when.states, ({ element }) => element)
  const marked = editWritten(written, (source) => {
    for (const [id, states] of Object.entries(byElement)) {
      const value = states.map(({ name }) => name).join(' ')
      source.edit({ op: 'attribute', id: Number(id), name: STATE_ATTR, value })
    }
  })
  const shown = writtenPage(graph, { ...artboard, written: marked, width }, owner, {
    in: 'frame',
    plays
  })
  if (!shown) return null
  const names = new Set(when.states.map(({ name }) => name))
  markStates(shown.page, names)
  rewriteSheets(shown.page, (css) => answerStates(css, names))
  return shown.page
}

export interface StatePreviewOptions {
  /** Told how tall the page is in that window. */
  onHeight: (height: number) => void
  /** Told when nothing moves any more in a page that plays. */
  onEnd: () => void
}

/** The box of a page, which goes to the edge of its body's margins. */
function bodyWithMargins(body: HTMLElement): DOMRect {
  const { top, height } = body.getBoundingClientRect()
  const style = body.ownerDocument.defaultView?.getComputedStyle(body)
  const [above, below] = [style?.marginTop, style?.marginBottom].map(
    (margin) => Number.parseFloat(margin ?? '') || 0
  )
  return new DOMRect(0, top - above, body.offsetWidth, height + above + below)
}

/** Shows the page `previewed` names inside `host`, and nothing while it names none. */
export function useStatePreview(
  host: Readonly<Ref<HTMLElement | null>>,
  previewed: () => PreviewedState | null,
  { onHeight, onEnd }: StatePreviewOptions
): void {
  let frame: HTMLIFrameElement | null = null
  let isLoaded = false

  /** Gives the frame the height of the page, laid out in a window of the usual height. */
  function fit(doc: Document, { artboard, plays, width }: PreviewedState): void {
    if (!frame) return
    frame.style.width = `${width}px`
    frame.style.height = `${writtenWindowHeight(width)}px`
    // What comes in from below would count in the height of a page that plays.
    const { height } = plays ? artboard : writtenPageSize(doc.body, bodyWithMargins(doc.body))
    frame.style.height = `${height}px`
    onHeight(height)
  }

  async function waitForEnd(doc: Document, state: PreviewedState): Promise<void> {
    // A drawing that animates itself says nothing of when it ends.
    if (doc.querySelector('animate,animateMotion,animateTransform,set')) return
    // An animation given up is one whose element is gone, with the page.
    await Promise.allSettled([
      ...doc.getAnimations().map(({ finished }) => finished),
      ...playClips(doc).map(clipEnd)
    ])
    if (previewed() === state) onEnd()
  }

  function draw(): void {
    const state = previewed()
    const doc = frame?.contentDocument
    if (!frame || !isLoaded || !doc || !state) return
    const page = statePage(state, doc)
    if (!page) return
    doc.documentElement.replaceWith(doc.adoptNode(page.documentElement))
    fit(doc, state)
    if (state.plays) void waitForEnd(doc, state)
  }

  function open(element: HTMLElement): void {
    const opened = createArtboardFrame(element.ownerDocument, '')
    // Only what draws the artboard itself is found as its frame.
    delete opened.dataset.kalkaArtboard
    opened.addEventListener('load', () => {
      const doc = opened.contentDocument
      const state = previewed()
      if (opened !== frame || !doc || !state) return
      isLoaded = true
      offerArtboardFonts(doc, fontManager.browserFacesFor(state.graph.interVersion))
      addEveryArtboardFont(doc)
      draw()
      // Letters take another width once their font is there.
      void doc.fonts.ready.then(() => {
        const shown = previewed()
        return opened === frame && shown ? fit(doc, shown) : undefined
      })
    })
    frame = opened
    element.append(opened)
  }

  function close(): void {
    frame?.remove()
    frame = null
    isLoaded = false
  }

  watch(
    [host, () => previewed() !== null],
    ([element, isShown]) => {
      close()
      if (element && isShown) open(element)
    },
    { flush: 'post', immediate: true }
  )
  watch(previewed, draw, { flush: 'post' })
  onScopeDispose(close)
}
