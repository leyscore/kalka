import { useTimeoutFn } from '@vueuse/core'
import { computed, shallowRef, toRaw } from 'vue'

import {
  addProjectReference,
  addProjectRule,
  computeImageHash,
  editProjectRule,
  explainProjectDecision,
  removeProjectReference,
  removeProjectRule,
  restoreProjectReference,
  restoreProjectRule,
  setComponentUsage,
  setProjectBrief,
  setProjectKind,
  type ComponentUsage,
  type ProjectBrief,
  type ProjectKind
} from '@kalka/scene-graph'
import { useProjectMessages } from '@kalka/vue'

import { queueChatPrompt } from '@/app/ai/chat/queued-prompt'
import type { EditorStore } from '@/app/editor/active-store'
import { focusNodesOnTheirPage } from '@/app/editor/selection/focus'
import { useLeftPanel } from '@/app/shell/left-panel/use'
import { openExternalLink } from '@/app/shell/ui'

import BRIEF_PROMPT from './brief-prompt.md?raw'
import { recordDecision, removeDecision, restoreDecision } from './decisions'
import { mirrorProjectMemory } from './folder'
import { useProjectMemory } from './memory'

/** Images bigger than this are not kept as references: a reference is a look, not an asset. */
export const MAX_REFERENCE_IMAGE_BYTES = 8 * 1024 * 1024

/** A web address as typed: `linear.app` is `https://linear.app`; anything else is refused. */
export function normalizeReferenceURL(typed: string): URL | null {
  const text = typed.trim()
  if (!text) return null
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null
  } catch {
    return null
  }
}

/** How long a removed rule, decision or reference can be put back from where it was. */
export const REMOVAL_UNDO_MS = 8000

/** Something just removed from the panel, which its block offers to put back. */
export interface ProjectRemoval {
  block: 'rules' | 'decisions' | 'references'
  undo: () => void
}

/**
 * Everything the Project panel does: it reads the memory and writes through the scene-graph
 * helpers, keeps a Kalka folder's copy in step, and offers Undo for every removal.
 */
export function useProject(store: EditorStore) {
  const { memory, knowledge } = useProjectMemory(store)
  const messages = useProjectMessages()
  const { show } = useLeftPanel()
  const graph = () => toRaw(store.graph)
  const changed = () => mirrorProjectMemory(store)

  /**
   * The last removal, offered back in its own block rather than in a notification, so the
   * Undo sits where the item was and nothing piles up in a corner of the window.
   */
  const removal = shallowRef<ProjectRemoval | null>(null)
  const { start: keepUndo, stop: dropUndo } = useTimeoutFn(
    () => (removal.value = null),
    REMOVAL_UNDO_MS,
    { immediate: false }
  )

  function offerUndo(block: ProjectRemoval['block'], undo: () => void): void {
    removal.value = { block, undo }
    keepUndo()
  }

  function undoRemoval(): void {
    const last = removal.value
    removal.value = null
    dropUndo()
    last?.undo()
  }

  /** Decisions newest first, as a journal reads. */
  const decisions = computed(() => memory.value.decisions.toSorted((a, b) => b.at - a.at))

  function setBrief(field: keyof ProjectBrief, value: string): void {
    if (memory.value.brief[field] === value) return
    setProjectBrief(graph(), { [field]: value })
    changed()
  }

  function setKind(kind: ProjectKind): void {
    if (memory.value.kind === kind) return
    setProjectKind(graph(), kind)
    changed()
  }

  function fillBriefWithAgent(): void {
    queueChatPrompt(store, BRIEF_PROMPT, { displayText: messages.value.briefPrompt })
    show('ai')
  }

  function addRule(text: string): boolean {
    const rule = addProjectRule(graph(), text)
    if (rule) changed()
    return rule !== null
  }

  function editRule(id: string, text: string): void {
    const before = memory.value.rules.find((rule) => rule.id === id)
    if (!before || before.text === text.trim()) return
    if (!text.trim()) {
      removeRule(id)
      return
    }
    editProjectRule(graph(), id, text)
    changed()
  }

  function removeRule(id: string): void {
    const removed = removeProjectRule(graph(), id)
    if (!removed) return
    changed()
    offerUndo('rules', () => {
      restoreProjectRule(graph(), removed.rule, removed.index)
      changed()
    })
  }

  /** A decision written by hand: what was decided, in one line. */
  function noteDecision(text: string): boolean {
    const chosen = text.trim()
    if (!chosen) return false
    recordDecision(store, { title: chosen, chosen, source: 'person' })
    return true
  }

  function explainDecision(id: string, why: string): void {
    const before = memory.value.decisions.find((decision) => decision.id === id)
    if (!before || (before.why ?? '') === why.trim()) return
    explainProjectDecision(graph(), id, why)
    changed()
  }

  function forgetDecision(id: string): void {
    const removed = removeDecision(store, id)
    if (!removed) return
    offerUndo('decisions', () => restoreDecision(store, removed))
  }

  /** Whether any of these layers is still in the document, so a link to them can be shown. */
  function exists(nodeIds: readonly string[]): boolean {
    return nodeIds.some((id) => store.graph.getNode(id) !== undefined)
  }

  /** Shows the artboard a decision or a reference is about; false when it is gone. */
  async function reveal(nodeIds: readonly string[]): Promise<boolean> {
    return focusNodesOnTheirPage(store, nodeIds)
  }

  function addLink(typed: string): boolean {
    const url = normalizeReferenceURL(typed)
    if (!url) return false
    addProjectReference(graph(), {
      kind: 'link',
      title: url.hostname.replace(/^www\./, ''),
      url: url.href
    })
    changed()
    return true
  }

  /** Keeps an image file as a reference, in the document's images. False when it is not one. */
  async function addImage(file: File): Promise<boolean> {
    if (!file.type.startsWith('image/') || file.size > MAX_REFERENCE_IMAGE_BYTES) return false
    const bytes = new Uint8Array(await file.arrayBuffer())
    const hash = computeImageHash(bytes)
    if (!store.graph.images.has(hash)) store.graph.images.set(hash, bytes)
    addProjectReference(graph(), {
      kind: 'image',
      title: file.name.replace(/\.[^.]+$/, '') || messages.value.image,
      imageHash: hash
    })
    changed()
    return true
  }

  function removeReference(id: string): void {
    const removed = removeProjectReference(graph(), id)
    if (!removed) return
    changed()
    offerUndo('references', () => {
      restoreProjectReference(graph(), removed.reference, removed.index)
      changed()
    })
  }

  function openReference(id: string): void {
    const reference = memory.value.references.find((candidate) => candidate.id === id)
    if (!reference) return
    if (reference.nodeId && store.graph.getNode(reference.nodeId)) void reveal([reference.nodeId])
    else if (reference.url) void openExternalLink(reference.url)
  }

  return {
    memory,
    knowledge,
    decisions,
    removal,
    undoRemoval,
    exists,
    setBrief,
    setKind,
    fillBriefWithAgent,
    addRule,
    editRule,
    removeRule,
    noteDecision,
    explainDecision,
    forgetDecision,
    reveal,
    addLink,
    addImage,
    removeReference,
    openReference
  }
}

/** How one component is meant to be used, for its section in the Design tab. */
export function useComponentUsage(store: EditorStore, componentId: () => string | null) {
  const { memory } = useProjectMemory(store)
  const usage = computed<ComponentUsage>(() => {
    const id = componentId()
    return (
      (id ? memory.value.components[id] : undefined) ?? { when: '', avoid: '', accessibility: '' }
    )
  })

  function set(field: keyof ComponentUsage, value: string): void {
    const id = componentId()
    if (!id || usage.value[field] === value) return
    setComponentUsage(toRaw(store.graph), id, { [field]: value })
    mirrorProjectMemory(store)
  }

  return { usage, set }
}
