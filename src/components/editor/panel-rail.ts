import { computed, type Component } from 'vue'
import IconInstructions from '~icons/hugeicons/book-open-02'
import IconComments from '~icons/hugeicons/comment-01'
import IconAssets from '~icons/hugeicons/component'
import IconFolder from '~icons/hugeicons/folder-01'
import IconHistory from '~icons/hugeicons/git-branch'
import IconLayers from '~icons/hugeicons/layers-01'
import IconCode from '~icons/hugeicons/source-code'
import IconAgent from '~icons/hugeicons/sparkles'
import IconIssues from '~icons/hugeicons/task-01'

import {
  useCommentsMessages,
  useDesignCheckMessages,
  useI18n,
  useProjectMessages
} from '@kalka/vue'

import { useComments } from '@/app/comments/service'
import { useEditorStore } from '@/app/editor/active-store'
import { countIssues } from '@/app/editor/design-check/issue'
import { aiHidden } from '@/app/settings/preferences/store'
import { useLeftPanel, type RailPanel } from '@/app/shell/left-panel/use'
import { closeLeftIsland, leftIslandOpen } from '@/app/shell/workspace/islands'
import { islandsOn, setPanelPlacement, workspaceLayout } from '@/app/shell/workspace/layout'

export interface RailTab {
  panel: RailPanel
  label: string
  icon: Component
  testId: string
  /** How many problems wait behind the tab, and whether any is an error. */
  badge?: { count: number; severity: 'error' | 'warning' }
}

/** The rail's tabs, by what they are for: who designs, what the document holds, what ships it. */
export function useRailTabs() {
  const store = useEditorStore()
  const { panels } = useI18n()
  const project = useProjectMessages()
  const check = useDesignCheckMessages()
  const commentText = useCommentsMessages()
  const { openCount } = useComments(store)

  /** The page's errors and warnings; suggestions do not earn a badge. */
  const badge = computed((): RailTab['badge'] => {
    const found = store.designCheck.snapshot.value
    if (found?.pageId !== store.state.currentPageId) return undefined
    const { error, warning } = countIssues(found.issues)
    if (error + warning === 0) return undefined
    return { count: error + warning, severity: error > 0 ? 'error' : 'warning' }
  })

  const checkTab = computed((): RailTab => {
    const { tab, tabCount } = check.value
    const count = badge.value?.count
    return {
      panel: 'lint',
      label: count ? `${tab}, ${tabCount({ count })}` : tab,
      icon: IconIssues,
      testId: 'properties-tab-lint',
      badge: badge.value
    }
  })

  const commentsLabel = computed(() => {
    const { title, openCount: threads } = commentText.value
    return openCount.value > 0 ? `${title}, ${threads({ count: openCount.value })}` : title
  })

  const agent = computed((): RailTab[] => [
    ...(aiHidden.value
      ? []
      : [
          {
            panel: 'ai',
            label: panels.value.ai,
            icon: IconAgent,
            testId: 'properties-tab-ai'
          } as const
        ]),
    // What Kalka knows about the project, which every agent reads.
    {
      panel: 'instructions',
      label: project.value.title,
      icon: IconInstructions,
      testId: 'left-panel-instructions-tab'
    }
  ])
  const document = computed((): RailTab[] => [
    {
      panel: 'file',
      label: panels.value.layers,
      icon: IconLayers,
      testId: 'left-panel-layers-tab'
    },
    {
      panel: 'assets',
      label: panels.value.assets,
      icon: IconAssets,
      testId: 'left-panel-assets-tab'
    }
  ])
  const delivery = computed((): RailTab[] => [
    { panel: 'code', label: panels.value.code, icon: IconCode, testId: 'properties-tab-code' },
    {
      panel: 'folder',
      label: panels.value.folder,
      icon: IconFolder,
      testId: 'left-panel-folder-tab'
    },
    {
      panel: 'history',
      label: panels.value.versionsHistory,
      icon: IconHistory,
      testId: 'left-panel-history-tab'
    },
    {
      panel: 'comments',
      label: commentsLabel.value,
      icon: IconComments,
      testId: 'left-panel-comments-tab'
    },
    checkTab.value
  ])

  return { agent, document, delivery }
}

/** The document's own tabs stay chosen when pressed again, as in Figma; the others close. */
const STAYING: ReadonlySet<RailPanel> = new Set(['file', 'assets'])

/** Which panel the rail shows as chosen, and what a press on its tab does. */
export function useRailChoice() {
  const store = useEditorStore()
  const { activePanel, show, toggleAgent } = useLeftPanel()

  /**
   * The variables page covers the panels and the canvas, so no panel is chosen under it; nor is
   * one over the full-screen canvas while its card is closed.
   */
  function isShown(panel: RailPanel): boolean {
    if (store.state.variablesOpen || (islandsOn.value && !leftIslandOpen.value)) return false
    return activePanel.value === panel
  }

  /** Over the full-screen canvas a press opens the panel's card, and one more closes it. */
  function chooseCard(panel: RailPanel): void {
    const closing = isShown(panel)
    store.state.variablesOpen = false
    if (closing) {
      closeLeftIsland()
      return
    }
    show(panel)
    leftIslandOpen.value = true
  }

  function choose(panel: RailPanel): void {
    if (islandsOn.value) {
      chooseCard(panel)
      return
    }
    if (workspaceLayout.value.left === 'hidden') setPanelPlacement('left', 'docked')

    const shown = isShown(panel)
    const covered = store.state.variablesOpen && activePanel.value === panel
    store.state.variablesOpen = false
    if (panel === 'ai') {
      // Under the variables page the conversation is already there: closing the page shows it.
      if (!covered) toggleAgent()
    } else {
      show(shown && !STAYING.has(panel) ? 'file' : panel)
    }
  }

  return { isShown, choose }
}
