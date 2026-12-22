import { pageScreens } from '@kalka/scene-graph'

import type { EditorStore } from '@/app/editor/active-store'
import { addResponsiveVersions, needsResponsiveVersions } from '@/app/editor/breakpoints/auto'
import { notificationMessages } from '@/app/i18n/notifications'
import { linkScreens } from '@/app/prototype/auto-link'
import { openFlowMap } from '@/app/prototype/flow-map'
import { appPreferences } from '@/app/settings/preferences/store'
import { toast } from '@/app/shell/ui'

/**
 * What Kalka does when an agent finishes screens: a new desktop screen gets its
 * tablet and phone versions beside it, and the page's screens are linked into a prototype from
 * their buttons and links. Each is a preference (Settings, Workflow), one undo step, and said in
 * one notification that can take it back.
 */

/** Screens already given their versions here, so one the designer trimmed is not filled again. */
const handled = new WeakMap<EditorStore, Set<string>>()

function handledOf(store: EditorStore): Set<string> {
  let ids = handled.get(store)
  if (!ids) {
    ids = new Set()
    handled.set(store, ids)
  }
  return ids
}

/** The released layers that are whole screens: top-level frames of a page. */
function finishedScreens(store: EditorStore, released: readonly string[]) {
  return released.flatMap((id) => {
    const node = store.graph.getNode(id)
    const parent = node?.parentId ? store.graph.getNode(node.parentId) : undefined
    return node && parent?.type === 'CANVAS' && node.type === 'FRAME' ? [node] : []
  })
}

/**
 * An agent let go of `released`, the layers it was building. Screens among them get their
 * versions and their page its links, as the preferences say. Never throws: it only adds to what
 * the agent made.
 */
export async function afterAgentWork(
  store: EditorStore,
  released: readonly string[]
): Promise<void> {
  const { agentBreakpoints, autoPrototype } = appPreferences.value.workflow
  if ((!agentBreakpoints && !autoPrototype) || store.state.play) return
  const screens = finishedScreens(store, released)
  if (screens.length === 0) return
  const seen = handledOf(store)
  try {
    let steps = 0
    const desktops = agentBreakpoints
      ? screens.filter(
          (screen) => !seen.has(screen.id) && needsResponsiveVersions(store.graph, screen)
        )
      : []
    for (const screen of screens) seen.add(screen.id)
    const added =
      desktops.length > 0
        ? await addResponsiveVersions(
            store,
            desktops.map((s) => s.id)
          )
        : []
    if (added.length > 0) steps++

    const pageId = screens[0].parentId
    const linked =
      autoPrototype && pageId && pageScreens(store.graph, pageId).length > 1
        ? linkScreens(store, pageId, { keepApproved: true })
        : { links: 0, flow: false }
    if (linked.links > 0 || linked.flow) steps++
    if (steps === 0) return
    announce(store, {
      desktops: added.length > 0 ? desktops.map((screen) => screen.name) : [],
      links: linked.links,
      steps
    })
  } catch (error) {
    console.warn('[Agent work] Could not add responsive versions or links', error)
  }
}

function announce(
  store: EditorStore,
  done: { desktops: readonly string[]; links: number; steps: number }
): void {
  const m = notificationMessages.get()
  const parts: string[] = []
  if (done.desktops.length === 1) parts.push(m.responsiveAdded({ name: done.desktops[0] }))
  else if (done.desktops.length > 1)
    parts.push(m.responsiveAddedMany({ count: String(done.desktops.length) }))
  if (done.links > 0) parts.push(m.screensLinked({ count: String(done.links) }))
  let heading: string = m.screensLinkedTitle
  if (done.desktops.length > 0)
    heading = done.links > 0 ? m.responsiveAndPrototypeTitle : m.responsiveAddedTitle
  toast.notify({
    heading,
    message: parts.join(' ') || m.flowStarted,
    actions: [
      ...(done.links > 0 ? [{ label: m.openFlowMap, primary: true, run: openFlowMap }] : []),
      {
        label: m.undo,
        run: () => {
          for (let step = 0; step < done.steps; step++) store.undoAction()
        }
      }
    ]
  })
}
