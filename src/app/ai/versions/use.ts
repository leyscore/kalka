import { watch } from 'vue'

import { useVersionsMessages } from '@kalka/vue'

import type { ChatSubmission } from '@/app/ai/chat/submission/types'
import type { EditorStore } from '@/app/editor/active-store'
import { toast } from '@/app/shell/ui'

import { queuedVersionJob, takeVersionJob, versionCount } from './requests'
import { startMix, startStates, startVersions, type VersionNames } from './start'
import { SCREEN_STATES, type ScreenState, type VersionLook } from './themes'

const LOOK_KEYS = {
  classic: 'lookClassic',
  bold: 'lookBold',
  minimal: 'lookMinimal',
  mix: 'lookMix'
} as const

const STATE_KEYS = {
  empty: 'stateEmpty',
  loading: 'stateLoading',
  error: 'stateError',
  'long-text': 'stateLongText'
} as const

/**
 * Versions and states for the chat panel: a message sent while the composer asks for several
 * versions writes them side by side, and the canvas menu and the versions bar hand their work
 * over here, where the main chat can be reached.
 */
export function useVersionRequests(options: {
  getStore: () => EditorStore
  sendMain: (message: ChatSubmission) => Promise<boolean>
  /** Whether the main chat can take a message now. */
  ready: () => boolean
}) {
  const t = useVersionsMessages()
  const names: VersionNames = {
    version: (letter, look: VersionLook | 'mix') =>
      t.value.versionName({ letter, look: t.value[LOOK_KEYS[look]] }),
    state: (screen, state: ScreenState) =>
      t.value.stateName({ screen, state: t.value[STATE_KEYS[state]] }),
    handedBack: (list) => t.value.handedBack({ names: list.join(', ') })
  }
  const start = { sendMain: options.sendMain, names }

  /**
   * Sends a message as versions when the composer asks for several. Returns false when the
   * message is an ordinary one, for the chat to send itself.
   */
  function intercept(message: ChatSubmission): boolean {
    const count = versionCount.value
    if (count === 1) return false
    versionCount.value = 1
    void startVersions(options.getStore(), message, count, start)
    return true
  }

  async function runJob(store: EditorStore): Promise<void> {
    if (!options.ready()) {
      toast.info(t.value.busy)
      takeVersionJob(store)
      return
    }
    const job = takeVersionJob(store)
    if (job?.kind === 'states') {
      if (await startStates(store, job.screenId, start)) {
        toast.info(t.value.statesDone({ count: SCREEN_STATES.length }))
      } else toast.info(t.value.needsScreen)
    } else if (job?.kind === 'mix') {
      await startMix(store, job.setId, job.frameIds, job.wish, start)
    }
  }

  watch(
    queuedVersionJob(),
    (job) => {
      // A job waits for its own document's chat, which may open later.
      if (job && job.store === options.getStore()) void runJob(job.store)
    },
    { immediate: true }
  )

  return { intercept }
}
