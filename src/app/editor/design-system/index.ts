import { compact } from 'es-toolkit'

import { INSTRUCTIONS_DIR, RULES_FILE } from '@/app/document/instructions/layout'
import { hasInstructions } from '@/app/document/instructions/read'
import { joinFolderPath } from '@/app/document/io/kalka-folder'
import type { EditorStore } from '@/app/editor/active-store'
import { notificationMessages } from '@/app/i18n/notifications'
import { toast, type ToastAction } from '@/app/shell/ui'
import { isTauri } from '@/app/tauri/env'

/** Layers a design system is read from: artboards, as an imported site's page is. */
const ARTBOARD_TYPES = new Set(['FRAME', 'COMPONENT', 'SECTION'])

function isArtboard(store: EditorStore, id: string): boolean {
  const node = store.graph.getNode(id)
  return !!node && ARTBOARD_TYPES.has(node.type) && node.parentId === store.state.currentPageId
}

/**
 * The artboards to read a design system from: the selected ones, or every artboard of the page
 * when none is selected, as right after a site is opened from its link.
 */
export function designSystemRoots(store: EditorStore): string[] {
  const selected = [...store.state.selectedIds].filter((id) => isArtboard(store, id))
  if (selected.length > 0) return selected
  return (store.graph.getNode(store.state.currentPageId)?.childIds ?? []).filter((id) =>
    isArtboard(store, id)
  )
}

/** Whether the selection holds an artboard to make a design system from. */
export function canMakeDesignSystem(store: EditorStore, ids: readonly string[]): boolean {
  return ids.length > 0 && ids.every((id) => isArtboard(store, id))
}

/** The folder a document is saved in, when it keeps instructions for its agents. */
async function instructionsFolder(store: EditorStore): Promise<string | null> {
  const path = store.getDocumentFilePath()
  if (!path || !isTauri()) return null
  try {
    const { stat } = await import('@tauri-apps/plugin-fs')
    if (!(await stat(path)).isDirectory) return null
    return (await hasInstructions(path)) ? path : null
  } catch {
    return null
  }
}

/** Adds one line to the project's rules, which every conversation with an agent starts from. */
async function addRule(folder: string, rule: string): Promise<void> {
  const { exists, readTextFile, writeTextFile } = await import('@tauri-apps/plugin-fs')
  const file = joinFolderPath(joinFolderPath(folder, INSTRUCTIONS_DIR), RULES_FILE)
  const text = (await exists(file)) ? await readTextFile(file) : '# Rules\n'
  if (text.includes(rule)) return
  await writeTextFile(file, `${text.replace(/\s*$/, '')}\n- ${rule}\n`)
}

/** The offer still showing for each document, which goes once its system is made another way. */
const offers = new WeakMap<EditorStore, number>()

/** The action that makes agents design with the system, for a document that keeps rules. */
function useForNewDesigns(folder: string, name: string, page: string): ToastAction {
  const messages = notificationMessages.get()
  return {
    label: messages.designSystemUse,
    primary: true,
    run: () => {
      void addRule(folder, messages.designSystemRule({ name, page }))
        .then(() => toast.info(notificationMessages.get().designSystemUsed))
        .catch((error: unknown) =>
          toast.error(notificationMessages.get().operationFailed({ error: String(error) }))
        )
    }
  }
}

/**
 * Makes the design system of artboards, such as a site opened from its link: variables, styles
 * and components, the artboards bound to them, and a page that shows the system, which opens.
 * One undo step, which the notification offers too.
 */
export async function makeDesignSystem(
  store: EditorStore,
  rootIds: readonly string[] = designSystemRoots(store)
): Promise<boolean> {
  const messages = notificationMessages.get()
  const offer = offers.get(store)
  if (offer !== undefined) toast.remove(offer)
  offers.delete(store)
  const name = store.state.documentName.trim() || undefined
  const result = store.createDesignSystem(rootIds, {
    name,
    pageName: messages.systemPageName,
    labels: {
      title: '{name}',
      subtitle: messages.systemPageSubtitle,
      colors: messages.systemPageColors,
      typography: messages.systemPageTypeSizes,
      fonts: messages.systemPageFonts,
      spacing: messages.systemPageSpacing,
      radius: messages.systemPageRadius,
      shadows: messages.systemPageShadows,
      components: messages.systemPageComponents,
      sample: messages.systemPageSample
    }
  })
  if (!result) {
    toast.info(messages.designSystemEmpty)
    return false
  }
  await store.switchPage(result.pageId)
  store.select([result.rootId])
  store.zoomToSelection()
  const page = store.graph.getNode(result.pageId)?.name ?? messages.systemPageName
  const collection = store.graph.variableCollections.get(result.collectionId)?.name ?? ''
  const folder = await instructionsFolder(store)
  // One notification: what was made, the way to keep agents on it, and the way back.
  toast.notify({
    heading: messages.designSystemCreatedTitle,
    message: messages.designSystemCreated({
      colors: result.counts.colors,
      sizes: result.counts.fontSizes,
      components: result.counts.components
    }),
    actions: compact([
      folder ? useForNewDesigns(folder, collection, page) : null,
      { label: messages.undo, run: () => store.undoAction() }
    ])
  })
  return true
}

/** After a site opens from its link: offers to make its design system, which it does not do itself. */
export function offerDesignSystem(store: EditorStore, site: string): void {
  const messages = notificationMessages.get()
  const id = toast.notify({
    heading: messages.makeDesignSystemOfferTitle({ site }),
    message: messages.makeDesignSystemOffer,
    actions: [
      {
        label: messages.makeDesignSystem,
        primary: true,
        run: () => {
          void makeDesignSystem(store)
        }
      }
    ]
  })
  offers.set(store, id)
}
