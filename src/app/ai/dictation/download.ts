import { useIntervalFn } from '@vueuse/core'
import { shallowRef } from 'vue'

import {
  downloadSpeechModel,
  refreshComputerSpeech,
  type SpeechDownload,
  type SpeechModelID
} from './system'

/** How often a running download reports how far it got. */
const POLL_MS = 500

/**
 * The speech model downloading in the background, for whoever shows its progress: the welcome,
 * then the chat. It survives the screen that started it; the desktop app does the download.
 */
export const speechDownload = shallowRef<SpeechDownload | null>(null)

let language = 'en'

async function follow(): Promise<void> {
  const status = await refreshComputerSpeech(language)
  speechDownload.value = status.download
  if (status.download?.status !== 'downloading') poller.pause()
}

const poller = useIntervalFn(
  () => {
    void follow()
  },
  POLL_MS,
  { immediate: false }
)

/** Starts downloading `id` for dictation in `lang` and follows it until it ends. */
export async function startSpeechDownload(id: SpeechModelID, lang: string): Promise<void> {
  language = lang
  speechDownload.value = await downloadSpeechModel(id)
  poller.resume()
}

/** The part of the download already on the computer, from 0 to 1. */
export function downloadedShare(download: SpeechDownload): number {
  return download.total > 0 ? Math.min(1, download.received / download.total) : 0
}
