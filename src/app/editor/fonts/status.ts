import { tryOnScopeDispose } from '@vueuse/core'
import { computed, ref } from 'vue'

import { computeAllLayouts } from '@kalka/core/layout'
import {
  fontFaceDemand,
  fontManager,
  fontResolver,
  PageFontUses,
  type DocumentFontStatus
} from '@kalka/core/text'
import { useEditorEvent } from '@kalka/vue'

import { useEditorStore, type EditorStore } from '@/app/editor/active-store'
import type { EditorPreparationHandle } from '@/app/editor/preparation/controller'

import { loadFont, requestLocalFontAccess } from './load'

/**
 * The fonts the current page uses and how each was found. The page is read once; after that only
 * the layers that change are, and an edit that changes no font leaves the answer as it is.
 */
function usePageFonts(editor: EditorStore) {
  const revision = ref(0)
  let page: { uses: PageFontUses; graph: EditorStore['graph'] } | null = null

  const changed = () => {
    revision.value++
  }
  const readAgain = () => {
    page = null
    changed()
  }
  /** Reads these layers again. A page that is still to be read has nothing to bring up to date. */
  const read = (ids: Iterable<string>) => {
    if (!page) return
    let differs = false
    for (const id of ids) differs = page.uses.update(id) || differs
    if (differs) changed()
  }

  const status = computed((): DocumentFontStatus => {
    void revision.value
    const { graph } = editor
    const { currentPageId } = editor.state
    if (page?.uses.pageId !== currentPageId || page.graph !== graph)
      page = { uses: new PageFontUses(graph, currentPageId), graph }
    return page.uses.status()
  })

  useEditorEvent('graph:replaced', readAgain)
  useEditorEvent('page:changed', readAgain)
  useEditorEvent('nodes:loaded', (ids, parentIds) => {
    if (page?.uses.load(ids, parentIds)) changed()
  })
  useEditorEvent('node:created', ({ id }) => read([id]))
  useEditorEvent('node:updated', (id) => read([id]))
  useEditorEvent('node:deleted', (id) => read([id]))
  useEditorEvent('node:reparented', (id) =>
    read([id, ...editor.graph.flattenTree(id).map(({ node }) => node.id)])
  )
  useEditorEvent('font:resolution-changed', changed)
  // A weight may be loaded only when a text first asks for it, and not always through the
  // resolver; once there, it settles the warning it raised.
  tryOnScopeDispose(fontManager.onBrowserFace(changed))

  return { status, readAgain }
}

/** Asks again for the fonts the page lacks, on this computer and online, and draws it with them. */
async function lookAgain(
  editor: EditorStore,
  { issues }: DocumentFontStatus,
  load: EditorPreparationHandle
): Promise<void> {
  if (fontManager.localAccessState() === 'prompt') await requestLocalFontAccess().catch(() => [])
  await Promise.all(
    issues.map(({ family, style }) => {
      // What failed before is not tried again until it is forgotten.
      fontManager.resetWebFontFailures(family, style)
      fontResolver.reset(fontFaceDemand({ family, style }))
      return loadFont(family, style, { signal: load.signal })
    })
  )
  editor.renderer?.invalidateAllPictures()
  computeAllLayouts(editor.graph, editor.state.currentPageId)
  load.update({ phase: 'preparing-render' })
  editor.requestRender()
  await load.shown(editor.state.sceneVersion)
}

/** Which fonts the page shows with another in their place, and what can be done about it. */
export function useDocumentFontStatus() {
  const editor = useEditorStore()
  const retrying = ref(false)
  const { status, readAgain } = usePageFonts(editor)

  async function retry(): Promise<void> {
    if (retrying.value) return
    retrying.value = true
    const load = editor.preparationController.begin({ kind: 'font-retry' })
    try {
      await lookAgain(editor, status.value, load)
      readAgain()
      load.complete()
    } catch {
      load.fail('font-failed')
    } finally {
      retrying.value = false
    }
  }

  return {
    status,
    retrying,
    retry,
    selectAffectedNodes: () => editor.select(status.value.issues.flatMap(({ nodeIds }) => nodeIds))
  }
}
