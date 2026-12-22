import { useDebounceFn } from '@vueuse/core'
import { nextTick, ref } from 'vue'

import type { SceneNode } from '@kalka/scene-graph'
import { useEditorEvent } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'

import { startCodeEdit, type CanvasEdits, type CodeEdit } from '../edit'
import type { CodeLayer } from '../layers/links'

/** Typing draws after a pause this long, in ms, and at least this often while it goes on. */
const PAUSE = 350
const LONGEST_WAIT = 1_000

interface CodePreviewOptions {
  code: () => string
  /** The canvas shows the code: each of its layers came from a line of it. */
  onDrawn: (layers: CodeLayer[]) => void
  /** A preview ended, well or not, and leaves the canvas as it is now. */
  onEnd: () => void
}

/**
 * Draws Design JSX on the canvas while it is typed: one preview at a time, the last one typed
 * winning, all within one edit of the layers that were selected.
 */
export function useCodePreview({ code, onDrawn, onEnd }: CodePreviewOptions) {
  const store = useEditorStore()
  const status = ref<'idle' | 'updating' | 'updated' | 'error'>('idle')
  const error = ref('')
  const editing = ref(false)
  let edit: CodeEdit | null = null

  /** Numbers what was typed: a preview of anything but the latest has no say. */
  let latest = 0
  let running = false
  let scheduled: Promise<void> | undefined
  let queue = Promise.resolve()

  /**
   * While new code waits for its preview, or is being drawn, the links between code and layers are
   * out of date. Canvas edits from that time are collected here and applied again after the
   * preview, which would otherwise draw over them.
   */
  let waiting = false
  let missed = new Map<string, Partial<SceneNode>>()
  /** The preview puts what it drew in the edited layers, which is no edit of theirs. */
  let settling = false
  /** Layers a preview draws in, before they become the edited ones. */
  const drawnApart = new Set<string>()
  useEditorEvent('node:created', ({ id }) => {
    if (running) drawnApart.add(id)
  })
  useEditorEvent('node:updated', (id, changes) => {
    if (settling || drawnApart.has(id) || !(waiting || running)) return
    missed.set(id, { ...missed.get(id), ...structuredClone(changes) })
  })

  function takeMissed(): CanvasEdits {
    const edits = missed
    missed = new Map()
    waiting = false
    return edits
  }

  /** Leaves edits a preview could not make to the next one, under any made since. */
  function giveBack(edits: CanvasEdits) {
    for (const [id, changes] of edits) missed.set(id, { ...changes, ...missed.get(id) })
  }

  function fail(problem: unknown) {
    status.value = 'error'
    error.value = problem instanceof Error ? problem.message : String(problem)
  }

  async function draw(version: number) {
    if (version !== latest || !code().trim()) return
    let edits = takeMissed()
    status.value = 'updating'
    error.value = ''
    running = true
    try {
      edit ??= startCodeEdit(store)
      editing.value = true
      const layers = await edit.preview(code(), () => {
        settling = true
      })
      // Edits made meanwhile were drawn over like those from before.
      giveBack(edits)
      edits = missed
      missed = new Map()
      if (version === latest) {
        onDrawn(layers)
        status.value = 'updated'
      }
    } catch (problem) {
      if (version === latest) {
        fail(problem)
        // The code still waits to be drawn: its next preview makes these edits and later ones.
        waiting = true
        giveBack(edits)
        return
      }
    } finally {
      running = false
      settling = false
      drawnApart.clear()
      onEnd()
    }
    if (edits.size === 0) return
    const drawn = edit
    // Links are made on the next tick; only then can the edits be written into the code.
    if (version === latest) await nextTick()
    if (version === latest) drawn?.reapply(edits)
    else giveBack(edits)
  }

  const schedule = useDebounceFn(
    (version: number) => {
      queue = queue.then(() => draw(version))
      return queue
    },
    PAUSE,
    { maxWait: LONGEST_WAIT }
  )

  /** Forgets the edit: the code on show becomes that of other layers. */
  function leave() {
    edit = null
    editing.value = false
  }

  /** Lets what was typed so far be drawn, then ends the edit. Previews are recorded already. */
  async function finish() {
    await scheduled
    await queue
    latest += 1
    takeMissed()
    leave()
  }

  return {
    status,
    error,
    /** Whether layers are being edited. */
    editing,
    isDrawing: () => running,

    /** The code changed under the person's hands. */
    typed() {
      error.value = ''
      latest += 1
      waiting = true
      scheduled = schedule(latest)
    },

    clear() {
      status.value = 'idle'
      error.value = ''
    },
    leave,
    finish,

    /** Drops what was typed and brings back the page from before it. */
    async reset() {
      latest += 1
      await scheduled
      await queue
      takeMissed()
      edit?.reset()
      leave()
    }
  }
}
