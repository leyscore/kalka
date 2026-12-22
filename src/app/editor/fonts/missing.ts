import { uniq } from 'es-toolkit/array'
import { computed, ref, shallowRef, watch, type Ref } from 'vue'

import type { DocumentFontStatus, FontLoadedSource } from '@kalka/core/text'
import { DEFAULT_FONT_FAMILY, styleToWeight, type SceneNode } from '@kalka/scene-graph'
import { useEditorEvent } from '@kalka/vue'

import { useEditorStore, type EditorStore } from '@/app/editor/active-store'
import { addCatalogueFont, catalogueFamilies, type CatalogueFont } from '@/app/editor/fonts/project'

/** Where a face drew from that the document does not carry: the computer, or the document. */
const KEPT_SOURCES = new Set<FontLoadedSource>(['project', 'bundled', 'fallback', 'registered'])

function createNoticeState(editor: EditorStore) {
  const state = {
    /** Families the catalogue was asked about, and what it has of them. */
    checked: shallowRef(new Set<string>()),
    catalogue: shallowRef(new Map<string, CatalogueFont>()),
    dismissed: ref(false),
    /** The faces set aside in the font issues, by family and style. */
    dismissedFaces: shallowRef<ReadonlySet<string>>(new Set()),
    adding: ref(false),
    failed: ref<string | null>(null)
  }
  editor.onEditorEvent('graph:replaced', () => {
    state.dismissed.value = false
  })
  return state
}

/**
 * The font notices of each open document. They outlive the component that shows them, which the
 * full-screen canvas mounts anew: a notice put away there would come back.
 */
const noticeStates = new WeakMap<EditorStore, ReturnType<typeof createNoticeState>>()

function noticeState(editor: EditorStore) {
  let state = noticeStates.get(editor)
  if (!state) {
    state = createNoticeState(editor)
    noticeStates.set(editor, state)
  }
  return state
}

/**
 * The fonts a page names that the document does not carry, and which of them the free catalogue
 * has: those can be added in one click, so the design draws as intended offline and for anyone
 * who opens it; the rest can be replaced with a family that is there.
 */
export function useMissingDocumentFonts(status: Ref<DocumentFontStatus>) {
  const editor = useEditorStore()
  const { checked, catalogue, dismissed, dismissedFaces, adding, failed } = noticeState(editor)
  const revision = ref(0)
  useEditorEvent('fonts:changed', () => revision.value++)
  useEditorEvent('graph:replaced', () => revision.value++)

  /** Families the page uses that draw from no file the document or Kalka keeps. */
  const unkept = computed(() => {
    void revision.value
    return uniq(
      status.value.faces
        .filter(
          (face) =>
            face.family !== DEFAULT_FONT_FAMILY &&
            !editor.graph.fonts.has(face.family) &&
            !(face.source && KEPT_SOURCES.has(face.source))
        )
        .map((face) => face.family)
    )
  })

  watch(
    unkept,
    async (families) => {
      const unchecked = families.filter((family) => !checked.value.has(family))
      if (unchecked.length === 0) return
      checked.value = new Set([...checked.value, ...unchecked])
      const found = await catalogueFamilies(unchecked)
      if (found.size > 0) catalogue.value = new Map([...catalogue.value, ...found])
    },
    { immediate: true }
  )

  /** Families to add in one click. */
  const addable = computed(() => unkept.value.filter((family) => catalogue.value.has(family)))

  /** Families that draw with another face and that the catalogue does not have. */
  const unavailable = computed(() =>
    uniq(
      status.value.issues
        .map((issue) => issue.family)
        .filter((family) => checked.value.has(family) && !catalogue.value.has(family))
    )
  )

  const offered = computed(() => (dismissed.value ? [] : addable.value))

  async function addAll(): Promise<boolean> {
    if (adding.value) return false
    adding.value = true
    failed.value = null
    try {
      for (const family of addable.value) {
        const font = catalogue.value.get(family)
        if (font) await addCatalogueFont(editor, font)
      }
      return true
    } catch (error) {
      failed.value = error instanceof Error ? error.message : String(error)
      return false
    } finally {
      adding.value = false
    }
  }

  /**
   * Sets the texts that draw one face the computer lacks, a whole family or only one of its
   * styles, in another family at the weight chosen, as one step to undo.
   */
  function replaceFace(
    from: { family: string; style: string; nodeIds: readonly string[] },
    to: string,
    weight: number
  ) {
    const fromWeight = styleToWeight(from.style)
    const matches = (style: { fontFamily?: string; fontWeight?: number }, node: SceneNode) =>
      (style.fontFamily ?? node.fontFamily) === from.family &&
      (style.fontWeight ?? node.fontWeight) === fromWeight
    editor.undo.runBatch('Replace font', () => {
      for (const id of uniq(from.nodeIds)) {
        const node = editor.graph.getNode(id)
        if (node?.type !== 'TEXT') continue
        const changes: Partial<SceneNode> = {}
        if (matches({}, node)) Object.assign(changes, { fontFamily: to, fontWeight: weight })
        if (node.styleRuns.some((run) => matches(run.style, node)))
          changes.styleRuns = node.styleRuns.map((run) =>
            matches(run.style, node)
              ? { ...run, style: { ...run.style, fontFamily: to, fontWeight: weight } }
              : run
          )
        if (Object.keys(changes).length > 0) editor.updateNodeWithUndo(id, changes, 'Replace font')
      }
    })
  }

  return {
    addable,
    offered,
    replaceFace,
    unavailable,
    adding,
    failed,
    dismissedFaces,
    addAll,
    dismiss: () => {
      dismissed.value = true
    }
  }
}
