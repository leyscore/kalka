import { effectScope, shallowReactive } from 'vue'

import { readAgain } from '@kalka/core/tools'
import type { WrittenHTML } from '@kalka/scene-graph'

import type { EditorStore } from '@/app/editor/session'

import { missingFrom, sourceChanges, type Wanted } from './changes'
import { editsBetween, marksIn, readMarks, type ElementEdit, type MarkedCode } from './code'
import { componentLink, linkedTo, type ComponentLink } from './link'
import { native, type PropValues, type WrittenLine } from './native'
import { onProjectRefreshed, openedProject } from './project'
import { CONTENT } from './samples'

/** Why an edit on the canvas is not in the app's files. */
export type NotWritten =
  /** Its words or classes are worked out by code. */
  | 'computed'
  /** Layers were added, removed or moved, or a rule for a state was changed. */
  | 'structure'
  /** Written, and undone since something else in the app wins over it. */
  | 'overridden'
  /** The app's file changed at the same time. */
  | 'outdated'
  /** The component could not be drawn again. */
  | 'broken'

export interface PlacedState {
  /** What the last edit wrote. */
  lines: readonly WrittenLine[]
  notWritten: NotWritten | null
  detail?: string
}

/** An edit in the app's files, with the code of the artboard from before it and from after. */
interface Step {
  id: number
  before: string
  after: string
  lines: readonly WrittenLine[]
}

interface Placed extends MarkedCode, WrittenHTML {
  /** The code as the app last drew it, before the document kept it in its own way. */
  drawn: string
  steps: Step[]
  undone: Step[]
}

/** The code of an artboard before and after an edit, and what the app must now show of it. */
interface Edited {
  before: WrittenHTML
  written: WrittenHTML
  wanted: readonly Wanted[]
  width: number
}

const codeOf = ({ html, ids }: Placed): WrittenHTML => (ids ? { html, ids } : { html })

/** Edits that come within this long of each other, as from a slider, are written once. */
const SETTLE_MS = 180

/**
 * Keeps the components of an app that a document shows and the app's files the same: an edit on
 * the canvas is written into the files, and a change of the files is drawn on the canvas.
 */
class PlacedComponents {
  readonly states = shallowReactive(new Map<string, PlacedState>())
  private readonly placed = new Map<string, Placed>()
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>()
  /** Artboards with an edit that waits for its turn to be written. */
  private readonly edited = new Set<string>()
  /** The artboard that is being drawn again, whose code changes by itself. */
  private drawing: string | null = null
  private queue: Promise<unknown> = Promise.resolve()

  constructor(private readonly editor: EditorStore) {
    editor.onEditorEvent('node:updated', (id, changes) => {
      if (changes.written && this.placed.has(id) && this.drawing !== id) this.settleSoon(id)
    })
    editor.onEditorEvent('graph:replaced', () => {
      this.placed.clear()
      this.states.clear()
    })
    // It lives as long as its document, whichever panel asked for it first, and keeps none alive.
    const self = new WeakRef(this)
    effectScope(true).run(() => {
      const { off } = onProjectRefreshed(() => {
        const own = self.deref()
        if (own) void own.refresh()
        else off()
      })
    })
  }

  /** Whether the canvas and the files are kept the same for an artboard. */
  isFollowed(artboardId: string): boolean {
    return this.placed.has(artboardId)
  }

  /** Starts to follow an artboard just drawn with these marks. */
  follow(artboardId: string, { html: drawn, marks }: MarkedCode): void {
    const written = this.editor.graph.getNode(artboardId)?.written
    if (!written) return
    this.placed.set(artboardId, { ...written, drawn, marks, steps: [], undone: [] })
    this.states.set(artboardId, { lines: [], notWritten: null })
  }

  /** Draws every component of the open app that the document shows again. */
  refresh(): Promise<void> {
    return this.inTurn(async () => {
      for (const { id, link } of this.linked()) await this.redraw(id, link)
    })
  }

  /** Draws one artboard with other properties. Undo brings the old ones back. */
  setProps(artboardId: string, props: PropValues): Promise<void> {
    return this.inTurn(async () => {
      const { editor } = this
      const artboard = editor.graph.getNode(artboardId)
      const link = artboard && componentLink(artboard)
      if (!link) return
      const finish = editor.captureDocumentChange()
      const next = { ...link, props }
      editor.graph.updateNode(artboardId, linkedTo(artboard, next))
      await this.redraw(artboardId, next)
      const change = finish()
      editor.pushUndoStep({
        label: 'Change component',
        forward: () => editor.restoreDocumentChange(change, 'after'),
        inverse: () => editor.restoreDocumentChange(change, 'before')
      })
    })
  }

  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const done = this.queue.then(work)
    this.queue = done.catch((error: unknown) => console.warn('[App components]', error))
    return done
  }

  private linked(): { id: string; link: ComponentLink }[] {
    const project = openedProject()?.project.name
    const { graph } = this.editor
    return graph
      .getPages()
      .flatMap((page) => graph.getChildren(page.id))
      .flatMap((node) => {
        const link = node.written ? componentLink(node) : undefined
        return link && link.project === project ? [{ id: node.id, link }] : []
      })
  }

  private settleSoon(id: string): void {
    clearTimeout(this.timers.get(id))
    this.edited.add(id)
    this.timers.set(
      id,
      setTimeout(() => {
        this.timers.delete(id)
        void this.inTurn(() => this.settle(id)).catch(() => undefined)
      }, SETTLE_MS)
    )
  }

  /** Brings the app's files to what an artboard now says, or to what they said before an undo. */
  private async settle(id: string): Promise<void> {
    if (!this.timers.has(id)) this.edited.delete(id)
    const placed = this.placed.get(id)
    const artboard = this.editor.graph.getNode(id)
    const link = artboard && componentLink(artboard)
    const { written } = artboard ?? {}
    if (!placed || !link || !written) return
    if (written.html === placed.html) {
      // Undone before it was written: what was said of it no longer holds.
      if (this.states.get(id)?.notWritten) this.note(id, { lines: [], notWritten: null })
      return
    }
    if (await this.travel(id, link, placed, written.html)) return
    const edits = editsBetween(codeOf(placed), written)
    if (edits === null) return this.note(id, { lines: [], notWritten: 'structure' })
    if (edits.length > 0) await this.write(id, link, placed, written, edits)
  }

  /** Undoes or redoes edits in the files when the artboard went back or forth in its history. */
  private async travel(id: string, link: ComponentLink, placed: Placed, html: string) {
    const folder = openedProject()?.folder
    const { steps, undone } = placed
    const back = steps.findLastIndex((step) => step.before === html)
    const forth = undone.findLastIndex((step) => step.after === html)
    if (!folder || (back === -1 && forth === -1)) return false
    const [from, into, at, to] =
      back === -1
        ? ([undone, steps, forth, 'after'] as const)
        : ([steps, undone, back, 'before'] as const)
    let isDone = true
    while (from.length > at && isDone) {
      const step = from[from.length - 1]
      isDone = (await native.swap(folder, step.id, to)).done
      if (!isDone) break
      from.pop()
      into.push(step)
    }
    Object.assign(placed, this.editor.graph.getNode(id)?.written)
    this.note(id, { lines: steps.at(-1)?.lines ?? [], notWritten: isDone ? null : 'outdated' })
    await this.redrawAll(id, link)
    return true
  }

  private async write(
    id: string,
    link: ComponentLink,
    placed: Placed,
    written: WrittenHTML,
    edits: ElementEdit[]
  ): Promise<void> {
    const open = openedProject()
    const { width = 0 } = this.editor.graph.getNode(id) ?? {}
    if (open?.project.name !== link.project) return
    const example = this.exampleEdit(link, edits)
    if (example) {
      const { graph } = this.editor
      const artboard = graph.getNode(id)
      if (artboard) graph.updateNode(id, linkedTo(artboard, example))
      return this.redraw(id, example)
    }
    const before = codeOf(placed)
    const { changes, wanted } = await sourceChanges(before, edits, {
      component: link.component,
      marks: marksIn(before, placed.marks),
      hasTailwind: open.project.hasTailwind,
      colors: open.project.colors,
      width
    })
    if (changes.length === 0) {
      placed.html = written.html
      placed.ids = written.ids
      return
    }
    const answer = await native.write(open.folder, changes)
    if ('refused' in answer) {
      this.note(id, { lines: [], notWritten: answer.refused })
      if (answer.refused === 'outdated') await this.redraw(id, link)
      return
    }
    const step = { ...answer, before: placed.html, after: written.html }
    if (!(await this.shows(open.folder, link, { before, written, wanted, width }))) {
      await native.swap(open.folder, answer.id, 'before')
      this.note(id, { lines: [], notWritten: 'overridden' })
      return this.redraw(id, link)
    }
    placed.steps.push(step)
    placed.undone = []
    placed.html = written.html
    placed.ids = written.ids
    this.note(id, { lines: answer.lines, notWritten: null })
    await this.redrawAll(id, link)
  }

  /** Whether the app, with its files as they are now, draws an edit as it was made. */
  private async shows(folder: string, link: ComponentLink, edit: Edited): Promise<boolean> {
    const { before, written, wanted, width } = edit
    try {
      const { html } = await native.draw(folder, link.component, link.props)
      const drawn = { ...before, html: readMarks(html).html }
      return (await missingFrom(drawn, written, wanted, width)).length === 0
    } catch {
      return false
    }
  }

  /** The link with new words, when only the words it was given as an example changed. */
  private exampleEdit(link: ComponentLink, edits: readonly ElementEdit[]): ComponentLink | null {
    const [{ words, style }] = edits
    if (edits.length !== 1 || !words || style || words.from !== link.props[CONTENT]) return null
    return { ...link, props: { ...link.props, [CONTENT]: words.to } }
  }

  /** Draws an artboard again, then the others, which may use the component just written. */
  private async redrawAll(id: string, link: ComponentLink): Promise<void> {
    await this.redraw(id, link)
    for (const other of this.linked()) if (other.id !== id) await this.redraw(other.id, other.link)
  }

  private async redraw(id: string, link: ComponentLink): Promise<void> {
    const open = openedProject()
    if (open?.project.name !== link.project) return
    const { editor } = this
    let code: MarkedCode
    try {
      code = readMarks((await native.draw(open.folder, link.component, link.props)).html)
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      return this.note(id, { lines: [], notWritten: 'broken', detail })
    }
    const artboard = editor.graph.getNode(id)
    // An edit made meanwhile is written first; the drawing after it has both.
    if (!artboard?.written || this.edited.has(id)) return
    const known = this.placed.get(id)
    if (artboard.written.html !== known?.html || code.html !== known.drawn) {
      this.drawing = id
      const made = await readAgain(editor.graph, artboard, { html: code.html })
      this.drawing = null
      if (made === 'outdated') return this.settleSoon(id)
      if (made === null) return
      editor.runLayoutForNode(editor.state.currentPageId)
      await editor.loadFontsForNodes([id])
      editor.requestRender()
    }
    const written = editor.graph.getNode(id)?.written ?? artboard.written
    const { steps = [], undone = [] } = known ?? {}
    this.placed.set(id, { ...written, marks: code.marks, drawn: code.html, steps, undone })
    const state = this.states.get(id)
    if (!state || state.notWritten === 'broken') this.note(id, { lines: [], notWritten: null })
  }

  private note(id: string, state: PlacedState): void {
    this.states.set(id, state)
  }
}

const known = new WeakMap<EditorStore, PlacedComponents>()

/** The components of an app that a document shows. */
export function placedComponents(editor: EditorStore): PlacedComponents {
  const own = known.get(editor) ?? new PlacedComponents(editor)
  known.set(editor, own)
  return own
}
