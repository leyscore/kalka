import {
  createPrototypeReaction,
  devStatusTargetsOf,
  flowStartingPoints,
  frameReview,
  startScreen,
  suggestScreenLinks,
  type SceneGraph
} from '@kalka/scene-graph'
import { orderKeyBetween } from '@kalka/scene-graph/order-keys'
import { prototypeMessages } from '@kalka/vue'

import type { EditorStore } from '@/app/editor/active-store'
import { notificationMessages } from '@/app/i18n/notifications'
import { toast } from '@/app/shell/ui'

import { openFlowMap } from './flow-map'

/**
 * The prototype drawn from the screens: buttons and links whose words name another screen lead
 * there on click, logos lead home, and a page with no flow gets one from its home screen. Only
 * layers that do nothing yet are touched, so links someone set stay as they are.
 */

export interface LinkedScreens {
  /** Links added. */
  links: number
  /** Whether a flow was added, starting at the home screen. */
  flow: boolean
}

/** Whether `id` sits in a frame marked ready for development or completed, itself included. */
function inApprovedFrame(graph: SceneGraph, id: string): boolean {
  return devStatusTargetsOf(graph, id).some((target) => {
    const status = frameReview(graph, target)?.status
    return status === 'ready' || status === 'completed'
  })
}

/**
 * Links the page's screens as one undo step; nothing changes when nothing is found. With
 * `keepApproved`, layers in a frame marked ready or completed are left as they are, since any
 * change would send that frame back to review: Kalka links on its own only what no one approved.
 */
export function linkScreens(
  store: EditorStore,
  pageId = store.state.currentPageId,
  { keepApproved = false }: { keepApproved?: boolean } = {}
): LinkedScreens {
  const { graph } = store
  const approved = (id: string) => keepApproved && inApprovedFrame(graph, id)
  const suggested = suggestScreenLinks(graph, pageId).filter((link) => !approved(link.sourceId))
  const home = flowStartingPoints(graph, pageId).length === 0 ? startScreen(graph, pageId) : null
  const start = home && !approved(home.id) ? home : null
  const flowStart = start && (suggested.length > 0 || hasLinks(store, pageId)) ? start : null
  if (suggested.length === 0 && !flowStart) return { links: 0, flow: false }
  store.undo.runBatch('Link screens', () => {
    for (const link of suggested) {
      const node = graph.getNode(link.sourceId)
      if (!node) continue
      store.updateNodeWithUndo(
        node.id,
        { reactions: [...node.reactions, createPrototypeReaction(link.destinationId)] },
        'Link screens'
      )
    }
    if (flowStart)
      store.updateNodeWithUndo(
        flowStart.id,
        {
          prototypeStartingPoint: {
            name: prototypeMessages.get().flowName({ count: '1' }),
            description: '',
            position: orderKeyBetween(null, null)
          }
        },
        'Link screens'
      )
  })
  store.requestRender()
  return { links: suggested.length, flow: !!flowStart }
}

/** Whether any layer of the page already leads somewhere. */
function hasLinks(store: EditorStore, pageId: string): boolean {
  const visit = (id: string): boolean =>
    store.graph.getChildren(id).some((child) => child.reactions.length > 0 || visit(child.id))
  return visit(pageId)
}

/** The Prototype tab's Link screens: links the page and says what it did, with a way back. */
export function linkScreensAndTell(store: EditorStore): void {
  const m = notificationMessages.get()
  const done = linkScreens(store)
  if (done.links === 0 && !done.flow) {
    toast.info(m.screensLinkedNone)
    return
  }
  toast.notify({
    heading: m.screensLinkedTitle,
    message: done.links > 0 ? m.screensLinked({ count: String(done.links) }) : m.flowStarted,
    actions: [
      { label: m.openFlowMap, primary: true, run: openFlowMap },
      { label: m.undo, run: () => store.undoAction() }
    ]
  })
}
