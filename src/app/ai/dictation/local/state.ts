import { useLocalStorage } from '@vueuse/core'
import { reactive } from 'vue'

export type LocalSpeechStatus = 'absent' | 'downloading' | 'loading' | 'ready' | 'failed'

/**
 * The speech model on this device: whether it is here, and how far its first download got. The
 * chat's field shows this while the model arrives, so the person knows why dictation waits.
 */
export const localSpeech = reactive({
  status: 'absent' as LocalSpeechStatus,
  /** The share of the model downloaded, from 0 to 1. */
  progress: 0,
  /** Megabytes of the whole model, once the download knows it. */
  totalMB: 0
})

/** Whether the model was downloaded before, so preparing it reads the cache rather than the web. */
export const downloaded = useLocalStorage('kalka:dictation:local-model', false)

/** Whether this browser can run the model at all. */
export function localSpeechSupported(): boolean {
  return typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined'
}
